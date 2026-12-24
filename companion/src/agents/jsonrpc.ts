/** JSON messages, one per line, over a child process. */
import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { killTree } from "../exec.js";

export class LineProcess {
  readonly child: ChildProcess;
  private err = "";
  private closed = false;
  private closers: Array<(e: Error) => void> = [];

  constructor(name: string, cmd: string, args: string[], cwd: string, env: Record<string, string | undefined> | undefined, onLine: (msg: any) => void) {
    this.child = spawn(cmd, args, { cwd, env: { ...process.env, ...env } as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "pipe"], detached: true });
    this.child.stdin!.on("error", () => {});
    this.child.stderr!.on("data", (d) => { this.err = (this.err + d).slice(-4000); });
    createInterface({ input: this.child.stdout! }).on("line", (line) => {
      if (!line.trim()) return;
      let msg: any;
      try { msg = JSON.parse(line); } catch { return; }
      onLine(msg);
    });
    const end = (why: string) => {
      if (this.closed) return;
      this.closed = true;
      const e = new Error(`${name} ${why}${this.err.trim() ? `\n${this.err.trim().slice(-800)}` : ""}`);
      for (const f of this.closers) f(e);
    };
    this.child.on("error", (e) => end(`could not start: ${e.message}`));
    this.child.on("close", (code) => end(`stopped (exit code ${code}).`));
  }
  onClose(f: (e: Error) => void) { this.closers.push(f); }
  send(msg: unknown) { if (!this.closed) this.child.stdin!.write(JSON.stringify(msg) + "\n"); }
  get alive() { return !this.closed; }
  close() { this.child.stdin!.end(); killTree(this.child.pid); }
}

export class JsonRpc {
  private seq = 0;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  readonly proc: LineProcess;

  constructor(
    name: string, cmd: string, args: string[], cwd: string, env: Record<string, string> | undefined,
    private onNotify: (method: string, params: any) => void,
    private onRequest: (method: string, params: any) => Promise<any>,
  ) {
    this.proc = new LineProcess(name, cmd, args, cwd, env, (m) => this.receive(m));
    this.proc.onClose((e) => { for (const p of this.pending.values()) p.reject(e); this.pending.clear(); });
  }

  private receive(m: any) {
    if (m.method && m.id !== undefined) {
      this.onRequest(m.method, m.params).then(
        (result) => this.proc.send({ jsonrpc: "2.0", id: m.id, result }),
        (e) => this.proc.send({ jsonrpc: "2.0", id: m.id, error: { code: e.code ?? -32603, message: e.message } }),
      );
    } else if (m.method) this.onNotify(m.method, m.params);
    else {
      const p = this.pending.get(m.id);
      this.pending.delete(m.id);
      if (m.error) p?.reject(Object.assign(new Error(m.error.message + (typeof m.error.data === "string" ? `: ${m.error.data}` : "")), { code: m.error.code }));
      else p?.resolve(m.result);
    }
  }

  request(method: string, params: unknown, timeout = 0): Promise<any> {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      if (!this.proc.alive) return reject(new Error("The agent has stopped."));
      const t = timeout ? setTimeout(() => { this.pending.delete(id); reject(new Error(`No answer to ${method} within ${timeout / 1000} s.`)); }, timeout) : null;
      const done = <T>(f: (v: T) => void) => (v: T) => { if (t) clearTimeout(t); f(v); };
      this.pending.set(id, { resolve: done(resolve), reject: done(reject) });
      this.proc.send({ jsonrpc: "2.0", id, method, params });
    });
  }
  notify(method: string, params?: unknown) { this.proc.send({ jsonrpc: "2.0", method, params }); }
}
