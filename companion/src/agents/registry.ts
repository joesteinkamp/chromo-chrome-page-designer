import { mkdir, readFile, writeFile } from "node:fs/promises";
import type { ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { killTree, run, start, which, WINDOWS } from "../exec.js";
import { currentPath } from "../windows.js";
import type { AgentInfo } from "../protocol.js";
import { claude } from "./claude.js";
import { codex } from "./codex.js";
import { acpDriver, antigravity, cursor, grok } from "./acp.js";
import type { AgentDriver } from "./types.js";

const BUILT_IN = [claude, codex, cursor, grok, antigravity];

/** A second account, or any command that speaks ACP */
interface Extra { id: string; label: string; kind?: string; home?: string; command?: string; args?: string[] }

export interface Agent { id: string; name: string; driver: AgentDriver; env: Record<string, string>; custom: boolean }

export class Agents {
  private extras: Extra[] = [];
  private cache = new Map<string, AgentInfo>();
  private setups = new Map<string, ChildProcess>();
  private loaded: Promise<void> | null = null;

  constructor(private stateDir: string, private onOutput: (id: string, text: string) => void) {}

  private get file() { return path.join(this.stateDir, "agents.json"); }
  private load() {
    return (this.loaded ??= readFile(this.file, "utf8").then((t) => { this.extras = JSON.parse(t); }, () => {}));
  }

  async all(): Promise<Agent[]> {
    await this.load();
    return [
      ...BUILT_IN.map((driver) => ({ id: driver.kind, name: driver.name, driver, env: {}, custom: false })),
      ...this.extras.flatMap((x): Agent[] => {
        if (x.command) {
          return [{ id: x.id, name: x.label, env: {}, custom: true, driver: acpDriver({ kind: "acp", name: x.label, command: x.command, args: x.args ?? [], minVersion: "0", modes: ["supervised", "acceptEdits", "full"], install: { docs: "https://agentclientprotocol.com" }, login: [] }) }];
        }
        const driver = BUILT_IN.find((d) => d.kind === x.kind);
        return driver?.accountEnv && x.home ? [{ id: x.id, name: `${driver.name} (${x.label})`, driver, env: { [driver.accountEnv]: x.home }, custom: true }] : [];
      }),
    ];
  }

  async get(id: string): Promise<Agent> {
    const a = (await this.all()).find((x) => x.id === id);
    if (!a) throw new Error("That agent is not set up here.");
    return a;
  }

  async bin(a: Agent): Promise<string | null> {
    const main = await which(a.driver.command);
    if (main) return main;
    const alt = a.driver.fallback && (await which(a.driver.fallback));
    return alt && a.driver.verify && (await a.driver.verify(alt)) ? alt : null;
  }

  async list(refresh = false): Promise<AgentInfo[]> {
    if (refresh && WINDOWS) process.env.PATH = await currentPath(run);
    const agents = await this.all();
    return Promise.all(agents.map(async (a) => {
      const hit = this.cache.get(a.id);
      if (hit && !refresh) return hit;
      const info = await this.probe(a);
      this.cache.set(a.id, info);
      return info;
    }));
  }

  private async probe(a: Agent): Promise<AgentInfo> {
    const d = a.driver;
    const install = installFor(d);
    const info: AgentInfo = {
      id: a.id, kind: d.kind, name: a.name, state: "not-installed", modes: d.modes, models: [], docs: d.install.docs, custom: a.custom,
      minVersion: d.minVersion === "0" ? undefined : d.minVersion, installCommand: install && show(install),
      loginCommand: d.login.length ? show([d.command, ...d.login]) : undefined, updateCommand: d.update && show([d.command, ...d.update]), canAddAccount: Boolean(d.accountEnv),
    };
    const bin = await this.bin(a);
    if (!bin) return info;
    const v = await run(bin, ["--version"], { timeout: 10_000, ok: [1] }).catch(() => null);
    info.version = v?.stdout.match(/\d+\.\d+(\.\d+)?/)?.[0];
    if (info.version && info.minVersion && compare(info.version, info.minVersion) < 0) return { ...info, state: "outdated" };
    const signedIn = await d.signedIn(bin, a.env).catch(() => null);
    info.state = signedIn === false ? "needs-sign-in" : signedIn ? "ready" : "unknown";
    if (signedIn !== false) info.models = await d.models(bin, a.env).catch(() => []);
    return info;
  }

  /** Run the vendor's own install, sign-in or update command. */
  async setup(id: string, action: "install" | "login" | "update"): Promise<{ ok: boolean; output: string }> {
    const a = await this.get(id);
    let argv: string[] | undefined;
    if (action === "install") argv = installFor(a.driver);
    else {
      const bin = await this.bin(a);
      const args = action === "login" ? a.driver.login : a.driver.update;
      if (bin && args?.length) argv = [bin, ...args];
    }
    if (!argv) throw new Error(`There is no automatic ${action} for ${a.name}. See ${a.driver.install.docs}`);
    this.cancelSetup(id);
    if (a.driver.accountEnv && a.env[a.driver.accountEnv]) await mkdir(a.env[a.driver.accountEnv], { recursive: true });
    return new Promise((resolve) => {
      const p = start(argv[0], argv.slice(1), { env: { ...process.env, ...a.env }, stdio: ["ignore", "pipe", "pipe"], group: true });
      this.setups.set(id, p);
      let output = "";
      const read = (d: Buffer) => { const t = d.toString().replace(/\u001b\[[0-9;?]*[A-Za-z]/g, ""); output = (output + t).slice(-8000); this.onOutput(id, t); };
      p.stdout!.on("data", read); p.stderr!.on("data", read);
      p.on("error", (e) => { output += e.message; });
      p.on("close", (code) => {
        if (this.setups.get(id) === p) this.setups.delete(id);
        this.cache.delete(id);
        resolve({ ok: code === 0, output });
      });
    });
  }
  cancelSetup(id: string) { killTree(this.setups.get(id)?.pid); this.setups.delete(id); }

  async add(x: { kind: string; label: string } | { command: string; args: string[]; label: string }): Promise<void> {
    await this.load();
    const label = x.label.trim().slice(0, 40);
    if (!label) throw new Error("Give this agent a name.");
    const id = `${"kind" in x ? x.kind : "acp"}-${randomUUID().slice(0, 8)}`;
    if ("kind" in x) {
      if (!BUILT_IN.find((d) => d.kind === x.kind)?.accountEnv) throw new Error("This agent supports one account only.");
      this.extras.push({ id, label, kind: x.kind, home: path.join(this.stateDir, "accounts", id) });
    } else {
      if (!x.command.trim()) throw new Error("Enter the command that starts this agent.");
      this.extras.push({ id, label, command: x.command.trim(), args: x.args });
    }
    await this.save();
  }
  async remove(id: string) { await this.load(); this.extras = this.extras.filter((x) => x.id !== id); this.cache.delete(id); await this.save(); }
  private async save() { await mkdir(this.stateDir, { recursive: true }); await writeFile(this.file, JSON.stringify(this.extras, null, 2)); }
  close() { for (const p of this.setups.values()) killTree(p.pid); }
}

const installFor = (d: AgentDriver, p = process.platform) => p === "darwin" ? d.install.mac : p === "win32" ? d.install.windows : d.install.linux;
const show = (argv: string[]) => (argv[0] === "/bin/sh" ? argv[2] : argv[0] === "powershell" ? argv[argv.length - 1] : argv.join(" "));

export function compare(a: string, b: string): number {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}
