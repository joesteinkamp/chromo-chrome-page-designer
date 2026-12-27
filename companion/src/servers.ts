/** Finds, starts, watches and stops the project's local web server. */
import type { ChildProcess } from "node:child_process";
import { access, readFile } from "node:fs/promises";
import { createServer, connect } from "node:net";
import path from "node:path";
import type { Server } from "node:http";
import { killTree, run, start, startShell } from "./exec.js";
import { serveFolder } from "./static-server.js";

const exists = (p: string) => access(p).then(() => true, () => false);

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address() as { port: number }; s.close(() => resolve(port)); });
  });
}

const portOpen = (port: number, host: string) => new Promise<boolean>((resolve) => {
  const c = connect({ port, host });
  const done = (v: boolean) => { c.destroy(); resolve(v); };
  c.once("connect", () => done(true)); c.once("error", () => done(false)); c.setTimeout(800, () => done(false));
});

export interface DevCommand { cmd: string; args: string[]; display: string; acceptsPort: boolean }

/** Plain HTML: we serve the folder ourselves and run nothing. */
export const STATIC: DevCommand = { cmd: "", args: [], display: "Serve this folder", acceptsPort: false };

/** Work out how this project starts, from its own files. */
export async function detectCommand(cwd: string, root: string): Promise<DevCommand | null> {
  const file = path.join(cwd, "package.json");
  if (!(await exists(file))) return (await exists(path.join(cwd, "index.html"))) ? STATIC : null;
  let pkg: any;
  try { pkg = JSON.parse(await readFile(file, "utf8")); } catch { return null; }
  const script = ["dev", "start", "serve"].find((s) => pkg.scripts?.[s]);
  if (!script) return null;
  let pm = "npm";
  for (const dir of [cwd, root]) {
    if (await exists(path.join(dir, "pnpm-lock.yaml"))) { pm = "pnpm"; break; }
    if (await exists(path.join(dir, "yarn.lock"))) { pm = "yarn"; break; }
    if ((await exists(path.join(dir, "bun.lockb"))) || (await exists(path.join(dir, "bun.lock")))) { pm = "bun"; break; }
    if (await exists(path.join(dir, "package-lock.json"))) break;
  }
  const body = String(pkg.scripts[script]);
  const acceptsPort = /\b(vite|astro|next|nuxt|remix|react-router|webpack(-dev-server)?|storybook|ng serve|gatsby|parcel)\b/.test(body) && !/&&|\|\||;|concurrently|turbo|npm-run-all/.test(body);
  return { cmd: pm, args: ["run", script], display: `${pm} run ${script}`, acceptsPort };
}

// Dev servers that update the page themselves. Their build and preview commands do not.
const HMR = /(?:^|[\s;&|("'])(?:\S*\.bin\/)?(?:vite|next|nuxt|nuxi|astro|remix|react-router|webpack-dev-server|webpack serve|storybook|start-storybook|ng serve|gatsby|parcel|svelte-kit)(?:@[\w.-]+)?(?=$|[\s;&|)"'])(?!\s+(?:build|start|preview|export)\b)/;
const SCRIPT_CALL = /(?:^|[\s;&|(])(?:npm|pnpm|yarn|bun)\s+(?:run(?:-script)?\s+)?([\w:.-]+)/g;

/** Does this command's server hot reload, so pages need no reload after an edit? */
export function hasHotReload(command: DevCommand | string | null, scripts: Record<string, string> = {}): boolean {
  const runs = (line: string, seen: Set<string>): boolean => HMR.test(line) || [...line.matchAll(SCRIPT_CALL)].some(([, name]) => {
    if (seen.has(name) || !Object.hasOwn(scripts, name) || typeof scripts[name] !== "string") return false;
    seen.add(name);
    return runs(scripts[name], seen);
  });
  if (command === null || command === STATIC) return false;
  if (typeof command === "string") return runs(command, new Set());
  return command.acceptsPort === true || runs([command.cmd, ...command.args].join(" "), new Set());
}

export interface ServerState { workspace: string; status: "starting" | "running" | "stopped" | "failed"; url?: string; owned: boolean; error?: string }

export class DevServer {
  state: ServerState;
  private child: ChildProcess | null = null;
  private log: string[] = [];
  private files: Server | null = null;

  constructor(workspace: string, private cwd: string, private onChange: (s: ServerState) => void) {
    this.state = { workspace, status: "stopped", owned: false };
  }

  get logs(): string { return this.log.join("").slice(-8000); }
  private set(p: Partial<ServerState>) { this.state = { ...this.state, ...p }; this.onChange(this.state); }

  /** Use a server the user already runs. It is never stopped by us. */
  attach(url: string) { this.set({ status: "running", url, owned: false }); }

  async start(command: DevCommand | string, timeout = 90_000): Promise<string> {
    await this.stop();
    const port = await freePort();
    if (command === STATIC) {
      this.files = await serveFolder(this.cwd, port);
      this.set({ status: "running", owned: true, url: `http://localhost:${port}`, error: undefined });
      return this.state.url!;
    }
    const env = { ...process.env, PORT: String(port), BROWSER: "none", FORCE_COLOR: "0", NO_COLOR: "1" };
    this.log = [];
    let child: ChildProcess;
    if (typeof command === "string") {
      // The user typed this command, so it runs the way it would in a terminal.
      child = startShell(command.replaceAll("{port}", String(port)), { cwd: this.cwd, env, group: true, stdio: ["ignore", "pipe", "pipe"] });
    } else {
      const args = [...command.args];
      if (command.acceptsPort) args.push(...(command.cmd === "npm" ? ["--"] : []), "--port", String(port));
      child = start(command.cmd, args, { cwd: this.cwd, env, group: true, own: true, stdio: ["ignore", "pipe", "pipe"] });
    }
    this.child = child;
    this.set({ status: "starting", owned: true, url: undefined, error: undefined });
    let announced: string | null = null;
    let failure: string | null = null;
    const read = (d: Buffer) => {
      const text = d.toString("utf8").replace(/\u001b\[[0-9;]*m/g, "");
      this.log.push(text);
      if (this.log.length > 400) this.log.splice(0, 200);
      announced ??= this.logs.match(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):\d+/)?.[0] ?? null;
    };
    child.stdout!.on("data", read); child.stderr!.on("data", read);
    child.on("error", (e) => { failure = e.message; });
    child.on("exit", (code) => {
      if (this.child !== child) return;
      this.child = null;
      failure ??= `The server stopped (exit code ${code}).\n${this.logs.slice(-1200)}`;
      this.set(this.state.status === "running" ? { status: "stopped", error: failure } : { status: "failed", error: failure });
    });
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (failure) throw new Error(failure);
      const url = announced ?? `http://localhost:${port}`;
      const p = Number(new URL(url).port);
      if ((await portOpen(p, "127.0.0.1")) || (await portOpen(p, "::1"))) {
        // A fixed port may already belong to the user's own server.
        if (p !== port && !announced) { await sleep(150); continue; }
        this.set({ status: "running", url: url.replace(/127\.0\.0\.1|0\.0\.0\.0|\[::1?\]/, "localhost") });
        return this.state.url!;
      }
      await sleep(150);
    }
    await this.stop();
    const error = `The server did not start within ${timeout / 1000} seconds. If your site is already running, enter its address under Options.\n${this.logs.slice(-1200)}`;
    this.set({ status: "failed", error });
    throw new Error(error);
  }

  async stop(): Promise<void> {
    this.files?.closeAllConnections(); this.files?.close(); this.files = null;
    const c = this.child;
    this.child = null;
    if (c && c.exitCode === null) {
      const gone = new Promise<void>((r) => c.once("exit", () => r()));
      killTree(c.pid);
      await Promise.race([gone, sleep(4000)]);
    }
    if (this.state.status !== "stopped") this.set({ status: "stopped", url: undefined, error: undefined });
  }
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Servers already running from inside the project folder. */
export async function findRunning(project: string): Promise<string[]> {
  // Windows does not say which folder a server runs in. People enter its address instead.
  if (process.platform === "win32") return [];
  try {
    const out = (await run("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-F", "pn"], { timeout: 6000, ok: [1] })).stdout;
    const ports = new Map<string, Set<number>>();
    let pid = "";
    for (const line of out.split("\n")) {
      if (line[0] === "p") pid = line.slice(1);
      const m = line[0] === "n" && line.match(/:(\d+)$/);
      if (m) ports.set(pid, (ports.get(pid) ?? new Set()).add(Number(m[1])));
    }
    if (!ports.size) return [];
    const cwds = (await run("lsof", ["-a", "-d", "cwd", "-p", [...ports.keys()].join(","), "-F", "pn"], { timeout: 6000, ok: [1] })).stdout;
    const urls: string[] = [];
    for (const line of cwds.split("\n")) {
      if (line[0] === "p") pid = line.slice(1);
      if (line[0] === "n" && Number(pid) !== process.pid && (line.slice(1) === project || line.slice(1).startsWith(project + path.sep))) {
        for (const port of ports.get(pid) ?? []) {
          const url = `http://localhost:${port}`;
          const html = await fetch(url, { signal: AbortSignal.timeout(2000), headers: { accept: "text/html" } })
            .then((r) => (r.headers.get("content-type") ?? "").includes("text/html"), () => false);
          if (html) urls.push(url);
        }
      }
    }
    return [...new Set(urls)];
  } catch { return []; }
}
