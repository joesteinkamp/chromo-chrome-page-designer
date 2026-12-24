// Relay: state shape, partial updates, ID and Origin checks.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { check, deadline, finish, sleep, until } from "./util.mjs";
deadline(30_000);
const { WebSocket: WS } = createRequire(new URL("../relay/package.json", import.meta.url))("ws");
const p = spawn("npx", ["tsx", "src/server.ts"], { cwd: new URL("../relay", import.meta.url), env: { ...process.env, PORT: "3991" }, stdio: "ignore", detached: true });
const base = "http://127.0.0.1:3991", id = "a".repeat(32);
try {
  await until(async () => (await fetch(base + "/health")).ok);
  const call = async (name, args = {}) => {
    const r = await fetch(`${base}/mcp/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
    return (await r.json()).result.content[0].text;
  };
  const connect = (uid, origin) => new Promise((r) => {
    const ws = new WS(`ws://127.0.0.1:3991/ws?id=${uid}`, origin ? { origin } : {});
    ws.on("open", () => r(ws)); ws.on("error", () => r(null));
  });
  const ws = await connect(id, "chrome-extension://abc");
  check("extension connects", !!ws);
  const push = (data) => ws.send(JSON.stringify({ type: "state_update", data }));
  push({ pageUrl: "http://x/", selectedElement: { selector: "#a", computedStyles: {} } });
  push({ changes: [{ id: "c1", type: "style", selector: "#a", property: "color", from: "red", to: "blue" }] });
  await sleep(150);
  check("selection survives a change update", (await call("get_selected_element")).includes("#a"));
  check("change values are readable", /red.*blue/.test(await call("get_change_summary")));
  await call("resolve_change", { changeId: "c1" });
  push({ changes: [{ id: "c1", type: "style", selector: "#a", property: "color", from: "red", to: "green" }] });
  await sleep(100);
  check("resolved flag survives", (await call("get_changes")).includes('"resolved": true'));
  check("web page socket refused", !(await connect(id, "https://evil.example")));
  check("short ID refused", !(await connect("abcd1234")));
  const evil = await fetch(`${base}/mcp/${id}`, { method: "POST", headers: { origin: "https://evil.example" }, body: "{}" });
  check("web page HTTP refused", evil.status === 403 && !evil.headers.get("access-control-allow-origin"));
  ws.close();
} finally { try { process.kill(-p.pid); } catch {} }
finish();
