import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import { findCommand, launch, shellLaunch, system32, type Env, type Launch } from "./windows.js";

export const WINDOWS = process.platform === "win32";
/** A folder that is not there, so Git finds no hooks. `/dev/null` would be C:\dev\null, which others may create. */
export const NO_HOOKS = `core.hooksPath=${WINDOWS ? path.join(homedir(), ".chromo", "no-hooks") : "/dev/null"}`;

export class ExecError extends Error {
  constructor(public cmd: string, public code: number | null, public stdout: string, public stderr: string) {
    super(`${cmd} failed (${code}): ${(stderr || stdout).trim().slice(-600)}`);
  }
}

type Start = SpawnOptions & { /** Leads its own group, for killTree */ group?: boolean; /** The user's own project command */ own?: boolean };

/** Every program is started here. */
export function start(cmd: string, args: string[], { group, own, ...o }: Start): ChildProcess {
  if (!WINDOWS) return spawn(cmd, args, group ? { ...o, detached: true } : o);
  const env = (o.env ?? process.env) as Env, l = launch(cmd, args, env);
  // A .cmd file that calls `node` must not find one in the project folder.
  return go(l, { ...o, env: (l.batch && !own ? { ...env, NoDefaultCurrentDirectoryInExePath: "1" } : env) as NodeJS.ProcessEnv });
}
/** A command line the user typed or agreed to. */
export function startShell(command: string, o: Start): ChildProcess {
  return WINDOWS ? go(shellLaunch(command, (o.env ?? process.env) as Env), o) : start("/bin/sh", ["-c", command], o);
}
// `detached` would open a console window on Windows, and killTree does not need it there.
const go = (l: Launch, { group: _g, own: _o, ...o }: Start) => spawn(l.file, l.args, { windowsHide: true, ...o, windowsVerbatimArguments: l.verbatim });

type RunOpts = { cwd?: string; env?: Record<string, string | undefined>; input?: string | Buffer; timeout?: number; ok?: number[]; show?: boolean };

function collect(name: string, make: () => ChildProcess, opts: RunOpts): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    let p: ChildProcess;
    try { p = make(); } catch (e) { reject(e); return; }
    const out: Buffer[] = [], err: Buffer[] = [];
    const timer = opts.timeout ? setTimeout(() => { if (WINDOWS) killTree(p.pid); else p.kill("SIGKILL"); }, opts.timeout) : null;
    p.stdout!.on("data", (d) => out.push(d));
    p.stderr!.on("data", (d) => err.push(d));
    p.on("error", (e) => { if (timer) clearTimeout(timer); reject(e); });
    p.on("close", (code) => {
      if (timer) clearTimeout(timer);
      const stdout = Buffer.concat(out).toString("utf8"), stderr = Buffer.concat(err).toString("utf8");
      if (code === 0 || opts.ok?.includes(code ?? -1)) resolve({ stdout, stderr, code: code ?? 0 });
      else reject(new ExecError(name, code, stdout, stderr));
    });
    p.stdin!.on("error", () => {});
    p.stdin!.end(opts.input);
  });
}

/** Run a program with fixed arguments. Never goes through a shell. */
export function run(cmd: string, args: string[], opts: RunOpts = {}): Promise<{ stdout: string; stderr: string; code: number }> {
  const so: Start = { cwd: opts.cwd, env: { ...process.env, ...opts.env } as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "pipe"], ...(opts.show ? { windowsHide: false } : {}) };
  return collect(cmd, () => start(cmd, args, so), opts);
}

/** Run a command line the user typed or agreed to. */
export function runShell(command: string, opts: RunOpts = {}): Promise<{ stdout: string; stderr: string; code: number }> {
  const so: Start = { cwd: opts.cwd, env: { ...process.env, ...opts.env } as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "pipe"], own: true, ...(opts.show ? { windowsHide: false } : {}) };
  return collect(command, () => startShell(command, so), opts);
}

export async function which(cmd: string): Promise<string | null> {
  if (WINDOWS) return findCommand(cmd);
  try { return (await run("/usr/bin/which", [cmd], { timeout: 5000 })).stdout.trim().split("\n")[0] || null; }
  catch { return null; }
}

/** Stop a detached process and everything it started. */
export function killTree(pid: number | undefined): void {
  if (!pid) return;
  if (WINDOWS) {
    // Detached, so it finishes even if we exit now.
    spawn(system32("taskkill.exe"), ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true, detached: true }).on("error", () => { try { process.kill(pid); } catch { /* gone */ } }).unref();
    return;
  }
  const send = (sig: NodeJS.Signals) => { try { process.kill(-pid, sig); } catch { try { process.kill(pid, sig); } catch { /* gone */ } } };
  send("SIGTERM");
  setTimeout(() => send("SIGKILL"), 3000).unref();
}
