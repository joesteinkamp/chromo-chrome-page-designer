/** Which projects already have a companion. */
import { randomBytes, timingSafeEqual } from "node:crypto";
import WebSocket from "ws";
import { PORTS } from "./protocol.js";
import { proof } from "./server.js";

function ask(port: number, token: string): Promise<string | null> {
  return new Promise((resolve) => {
    const nonce = randomBytes(24).toString("hex");
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: `chrome-extension://${"a".repeat(32)}` });
    const end = (v: string | null) => { clearTimeout(t); ws.terminate(); resolve(v); };
    const t = setTimeout(() => end(null), 1500);
    ws.on("error", () => end(null)); ws.on("close", () => end(null));
    ws.on("message", (d) => {
      try {
        const m = JSON.parse(d.toString());
        if (m.hello) ws.send(JSON.stringify({ proof: proof(token, "client", m.nonce), nonce }));
        else if (m.ready) { const a = Buffer.from(String(m.proof)), b = Buffer.from(proof(token, "server", nonce)); end(a.length === b.length && timingSafeEqual(a, b) ? m.path : null); }
      } catch { end(null); }
    });
  });
}
export const findRunning = async (token: string): Promise<string[]> => (await Promise.all(PORTS.map((p) => ask(p, token)))).filter((p): p is string => !!p);
