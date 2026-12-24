import { spawn, type SpawnOptions } from "node:child_process";

export class ExecError extends Error {
  constructor(public cmd: string, public code: number | null, public stdout: string, public stderr: string) {
    super(`${cmd} failed (${code}): ${(stderr || stdout).trim().slice(-600)}`);
  }
}

/** Run a program with fixed arguments. Never goes through a shell. */
export function run(
  cmd: string, args: string[],
  opts: { cwd?: string; env?: Record<string, string | undefined>; input?: string | Buffer; timeout?: number; ok?: number[] } = {},
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const so: SpawnOptions = { cwd: opts.cwd, env: { ...process.env, ...opts.env } as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "pipe"] };
    const p = spawn(cmd, args, so);
    const out: Buffer[] = [], err: Buffer[] = [];
    const timer = opts.timeout ? setTimeout(() => p.kill("SIGKILL"), opts.timeout) : null;
    p.stdout!.on("data", (d) => out.push(d));
    p.stderr!.on("data", (d) => err.push(d));
    p.on("error", (e) => { if (timer) clearTimeout(timer); reject(e); });
    p.on("close", (code) => {
      if (timer) clearTimeout(timer);
      const stdout = Buffer.concat(out).toString("utf8"), stderr = Buffer.concat(err).toString("utf8");
      if (code === 0 || opts.ok?.includes(code ?? -1)) resolve({ stdout, stderr, code: code ?? 0 });
      else reject(new ExecError(cmd, code, stdout, stderr));
    });
    p.stdin!.on("error", () => {});
    p.stdin!.end(opts.input);
  });
}

export async function which(cmd: string): Promise<string | null> {
  try { return (await run(process.platform === "win32" ? "where" : "/usr/bin/which", [cmd], { timeout: 5000 })).stdout.trim().split("\n")[0] || null; }
  catch { return null; }
}

/** Stop a detached process and everything it started. */
export function killTree(pid: number | undefined): void {
  if (!pid) return;
  const send = (sig: NodeJS.Signals) => { try { process.kill(-pid, sig); } catch { try { process.kill(pid, sig); } catch { /* gone */ } } };
  send("SIGTERM");
  setTimeout(() => send("SIGKILL"), 3000).unref();
}
