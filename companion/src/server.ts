/**
 * The loopback connection to the extension.
 *
 * Any website can try to reach 127.0.0.1, so a caller must pass three checks:
 * the Host header must be loopback (stops DNS rebinding), the Origin must be a
 * browser extension, and both sides must prove they hold the pairing token.
 * The token itself is never sent, so a program squatting on our port learns
 * nothing from the extension.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import type { CompanionEvent } from "./protocol.js";
import { PORTS } from "./protocol.js";

export async function pairingToken(stateDir: string): Promise<string> {
  const file = path.join(stateDir, "token");
  const old = await readFile(file, "utf8").catch(() => "");
  if (/^[0-9a-f]{64}$/.test(old.trim())) return old.trim();
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  const token = randomBytes(32).toString("hex");
  await writeFile(file, token, { mode: 0o600 });
  await chmod(file, 0o600);
  return token;
}

export const proof = (token: string, side: "client" | "server", nonce: string) =>
  createHmac("sha256", token).update(`${side}:${nonce}`).digest("hex");

const equal = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export interface Hooks {
  call(method: string, params: unknown): Promise<unknown>;
  mcp(message: unknown): Promise<unknown | null>;
  name: string;
  path: string;
  onPaired?(): void;
}

export class LoopbackServer {
  private http: Server;
  private wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 * 1024 });
  private clients = new Set<WebSocket>();
  readonly mcpToken = randomBytes(24).toString("hex");
  port = 0;
  get connected() { return this.clients.size > 0; }

  constructor(private token: string, private hooks: Hooks) {
    this.http = createServer((req, res) => void this.onRequest(req, res));
    this.http.on("upgrade", (req, socket, head) => {
      const origin = req.headers.origin ?? "";
      if (!this.loopbackHost(req) || req.url !== "/ws" || !/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) { socket.destroy(); return; }
      this.wss.handleUpgrade(req, socket, head, (ws) => this.onSocket(ws));
    });
  }

  private loopbackHost(req: IncomingMessage) {
    const h = req.headers.host;
    return h === `127.0.0.1:${this.port}` || h === `localhost:${this.port}`;
  }

  async listen(ports: readonly number[] = PORTS): Promise<number> {
    for (const port of ports) {
      const ok = await new Promise<boolean>((resolve, reject) => {
        const fail = (e: NodeJS.ErrnoException) => (e.code === "EADDRINUSE" ? resolve(false) : reject(e));
        this.http.once("error", fail);
        this.http.listen(port, "127.0.0.1", () => { this.http.off("error", fail); resolve(true); });
      });
      if (ok) { const a = this.http.address(); this.port = typeof a === "object" && a ? a.port : port; return this.port; }
    }
    throw new Error("Chromo is already running in too many projects. Close one and try again.");
  }

  /** Only the canvas tools for agents. Agents are not browsers, so any Origin is refused. */
  private async onRequest(req: IncomingMessage, res: import("node:http").ServerResponse) {
    const deny = (code: number) => res.writeHead(code).end();
    if (!this.loopbackHost(req) || req.headers.origin) return deny(403);
    if (req.url !== "/mcp") return deny(404);
    if (!equal(req.headers.authorization ?? "", `Bearer ${this.mcpToken}`)) return deny(401);
    if (req.method !== "POST") return deny(405);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req) { size += c.length; if (size > 8_000_000) return deny(413); chunks.push(c); }
    let msg: any;
    try { msg = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return deny(400); }
    const out = Array.isArray(msg) ? (await Promise.all(msg.map((m) => this.hooks.mcp(m)))).filter(Boolean) : await this.hooks.mcp(msg);
    if (!out || (Array.isArray(out) && !out.length)) return void res.writeHead(202).end();
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(out));
  }

  private onSocket(ws: WebSocket) {
    const nonce = randomBytes(24).toString("hex");
    let ok = false;
    const timer = setTimeout(() => ws.close(4001, "Pairing timed out"), 5000);
    ws.send(JSON.stringify({ hello: 1, nonce }));
    ws.on("message", async (data) => {
      let m: any;
      try { m = JSON.parse(data.toString()); } catch { return ws.close(4002, "Bad message"); }
      if (!ok) {
        clearTimeout(timer);
        if (typeof m?.proof !== "string" || typeof m?.nonce !== "string" || !equal(m.proof, proof(this.token, "client", nonce))) return ws.close(4003, "Not paired");
        ok = true;
        this.clients.add(ws);
        ws.send(JSON.stringify({ ready: 1, proof: proof(this.token, "server", m.nonce), name: this.hooks.name, path: this.hooks.path }));
        this.hooks.onPaired?.();
        return;
      }
      if (m.ping) return ws.send('{"pong":1}');
      if (typeof m.method !== "string") return;
      try { ws.send(JSON.stringify({ id: m.id, result: (await this.hooks.call(m.method, m.params)) ?? {} })); }
      catch (e) { ws.send(JSON.stringify({ id: m.id, error: (e as Error).message })); }
    });
    ws.on("close", () => { clearTimeout(timer); this.clients.delete(ws); });
    ws.on("error", () => {});
  }

  broadcast(e: CompanionEvent) { const s = JSON.stringify(e); for (const c of this.clients) if (c.readyState === 1) c.send(s); }
  close() { for (const c of this.wss.clients) c.terminate(); this.http.closeAllConnections(); this.http.close(); }
}
