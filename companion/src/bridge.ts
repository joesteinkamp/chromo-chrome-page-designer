/**
 * Lets coding agents outside Page Designer use it, all on this computer.
 *
 *   agent  <- stdio, MCP ->  `chromo mcp`  <- socket ->  host.ts  <- browser ->  extension
 *
 * The socket is a file only this user can open, so no port is involved and no
 * website can reach it. On Windows it is a named pipe with a random name,
 * written to a file in the user's own folder; Windows lets other accounts see
 * that a pipe exists, but not write to it. It exists only while Page Designer is open.
 */
import { randomBytes } from "node:crypto";
import { chmodSync, unlinkSync } from "node:fs";
import { mkdir, readdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { connect, createServer, type Socket } from "node:net";
import path from "node:path";
import { createInterface } from "node:readline";
import { WINDOWS } from "./exec.js";
import { CANVAS_TOOLS, PAGE_TOOLS, serve } from "./mcp.js";

const NAME = /^mcp-\d+\.(sock|pipe)$/;
const PIPE = /^\\\\\.\\pipe\\chromo-mcp-[0-9a-f]{32}$/;
type Answer = { id: number; result?: string; error?: string };
type Reply = ((a: Answer) => void) & { close: () => void };

function lines(s: Socket, onLine: (m: any) => void) {
  let buf = "";
  s.setEncoding("utf8");
  s.on("data", (d: string) => {
    buf += d;
    for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) { try { onLine(JSON.parse(buf.slice(0, i))); } catch { s.destroy(); return; } }
    if (buf.length > 8_000_000) s.destroy();
  });
}

/** Browser side. Passes each request to the extension and its answer back. */
export async function listen(
  stateDir: string,
  ask: (r: { id: number; tool: string; args: unknown }) => void,
  windows = WINDOWS,
  pipe = `\\\\.\\pipe\\chromo-mcp-${randomBytes(16).toString("hex")}`,
): Promise<Reply> {
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  const file = path.join(stateDir, `mcp-${process.pid}.${windows ? "pipe" : "sock"}`), addr = windows ? pipe : file;
  const waiting = new Map<number, (a: Answer) => void>();
  let seq = 0;
  const server = createServer((s) => {
    s.on("error", () => {});
    lines(s, (m) => {
      const id = ++seq;
      waiting.set(id, (a) => { if (!s.destroyed) s.write(JSON.stringify({ ...a, id: m.id }) + "\n"); });
      ask({ id, tool: String(m.tool), args: m.args ?? {} });
    });
  });
  await unlink(file).catch(() => {});
  await new Promise<void>((ok, no) => { server.once("error", no); server.listen(addr, ok); });
  if (windows) await writeFile(file, pipe, { mode: 0o600 });
  else chmodSync(file, 0o600);
  const gone = () => { try { unlinkSync(file); } catch { /* already gone */ } };
  process.on("exit", gone);
  for (const s of ["SIGTERM", "SIGINT", "SIGHUP"] as const) process.on(s, () => process.exit(0));
  const reply = ((a: Answer) => { waiting.get(a.id)?.(a); waiting.delete(a.id); }) as Reply;
  reply.close = () => { server.close(); gone(); };
  return reply;
}

const CLOSED = "Page Designer is not open. Ask the user to open its side panel in the browser, then try again.";

/** The browser window where Page Designer was opened last. */
async function open(stateDir: string): Promise<Socket> {
  const files = (await readdir(stateDir).catch(() => [])).filter((f) => NAME.test(f)).map((f) => path.join(stateDir, f));
  const dated = await Promise.all(files.map(async (f) => ({ f, at: await stat(f).then((s) => s.mtimeMs, () => 0) })));
  for (const { f } of dated.sort((a, b) => b.at - a.at)) {
    const isPipe = f.endsWith(".pipe");
    const addr = isPipe ? (await readFile(f, "utf8").catch(() => "")).trim() : f;
    if (isPipe && (!addr || (WINDOWS && !PIPE.test(addr)))) { void unlink(f).catch(() => {}); continue; }
    const s = await new Promise<Socket | null>((ok) => {
      const c = connect(addr);
      c.once("connect", () => ok(c));
      c.once("error", (e: NodeJS.ErrnoException) => {
        if (e.code === "ECONNREFUSED" || (isPipe && e.code === "ENOENT")) void unlink(f).catch(() => {});
        ok(null);
      });
    });
    if (s) return s;
  }
  throw new Error(CLOSED);
}

export async function askBrowser(stateDir: string, tool: string, args: unknown, ms = 30_000): Promise<string> {
  const text = JSON.stringify({ id: 1, tool, args }) + "\n";
  if (Buffer.byteLength(text) > 900_000) throw new Error("That is too much for one call. Split it into smaller ones."); // the browser's limit is 1 MB
  const s = await open(stateDir);
  try {
    return await new Promise<string>((ok, no) => {
      const t = setTimeout(() => no(new Error("Page Designer did not answer in time.")), ms);
      s.on("close", () => { clearTimeout(t); no(new Error(CLOSED)); }); s.on("error", () => {});
      lines(s, (a: Answer) => { clearTimeout(t); if (a.error !== undefined) no(new Error(a.error)); else ok(a.result ?? ""); });
      s.write(text);
    });
  } finally { s.destroy(); }
}

/** `chromo mcp`: what other agents run. Only MCP messages may go to stdout. */
export async function runMcp(stateDir: string): Promise<void> {
  const tools = [...PAGE_TOOLS, ...CANVAS_TOOLS.filter((t) => t.name !== "page_selection")];
  const running = new Set<Promise<void>>();
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue;
    let msg: any;
    try { msg = JSON.parse(line); } catch { process.stdout.write('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Bad JSON"}}\n'); continue; }
    const job = serve(msg, tools, (name, args) => askBrowser(stateDir, name, args)).then((r) => { if (r) process.stdout.write(JSON.stringify(r) + "\n"); });
    running.add(job); void job.finally(() => running.delete(job));
  }
  await Promise.all(running);
}
