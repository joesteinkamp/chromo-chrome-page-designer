import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { launch } from "./cdp.mjs";

export const EXT = fileURLToPath(new URL("../dist", import.meta.url));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Each script stops on its own so a hang never blocks the rest. */
export function deadline(ms = 50_000) {
  setTimeout(() => { console.error("DEADLINE"); process.exit(2); }, ms).unref();
}

let failures = 0;
export function check(name, ok, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : " — " + (typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 900)}`);
}
export const finish = () => process.exit(failures ? 1 : 0);

export async function until(fn, ms = 8000, step = 100) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(step);
  }
}

export async function vite(dir, port) {
  const p = spawn("npx", ["vite", "--port", String(port), "--strictPort", "--host", "127.0.0.1"], { cwd: dir, stdio: "ignore", detached: true });
  const url = `http://127.0.0.1:${port}/`;
  await until(async () => (await fetch(url)).ok, 15000);
  return { url, stop: () => { try { process.kill(-p.pid); } catch {} } };
}

export async function browser(opts = {}) {
  const b = await launch({ ext: EXT, ...opts });
  const sw = await b.sw("Chromo Design");
  await sw.eval(() => {
    globalThis.log = [];
    chrome.runtime.onMessage.addListener((m, s) => { log.push({ ...m, _tab: s.tab?.id }); });
    globalThis.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    globalThis.open_ = async (url, active = true) => {
      const t = await chrome.tabs.create({ url, active });
      for (let i = 0; i < 100; i++) { if ((await chrome.tabs.get(t.id)).status === "complete") break; await sleep(50); }
      await sleep(400);
      return t.id;
    };
    return 1;
  });
  return { ...b, sw };
}

/** A small Git project with a server, plus `npx chromo` running in it. */
export async function project(files = {}, { command = "node server.mjs {port}", defaults = true } = {}) {
  const { mkdtempSync, writeFileSync, mkdirSync, rmSync, realpathSync } = await import("node:fs");
  const { execFileSync } = await import("node:child_process");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  const home = realpathSync(mkdtempSync(path.join(tmpdir(), "chromo-e2e-")));
  const dir = path.join(home, "app");
  const sample = {
    "server.mjs": `import http from "node:http";import{readFileSync}from"node:fs";
http.createServer((q,r)=>{const p=q.url.split("?")[0];r.setHeader("content-type","text/html");r.setHeader("content-security-policy","default-src 'self' 'unsafe-inline'; frame-src 'none'; frame-ancestors 'none'");
try{r.end(readFileSync(new URL("."+(p==="/"?"/index.html":p+".html"),import.meta.url)))}catch{r.statusCode=404;r.end("no")}}).listen(process.argv[2],"127.0.0.1");`,
    "index.html": '<!doctype html><title>Home</title><body style="margin:0;height:3000px"><h1 id="t" style="color:red">Hello</h1><a href="/two">Two</a><input id="i"><p id="far" style="position:absolute;top:1500px">far</p></body>',
    "two.html": '<!doctype html><title>Two</title><h1 id="t">Second</h1>',
  };
  const all = { ...(defaults ? sample : {}), ...files };
  for (const [f, text] of Object.entries(all)) { mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); writeFileSync(path.join(dir, f), text); }
  const git = (...a) => execFileSync("git", ["-C", dir, "-c", "user.name=Test", "-c", "user.email=t@example.com", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("init", "-qb", "main"); git("config", "user.name", "Test"); git("config", "user.email", "t@example.com"); git("add", "-A"); git("commit", "-qm", "init");
  const cli = fileURLToPath(new URL("../companion/dist/cli.js", import.meta.url));
  const env = { ...process.env, CHROMO_HOME: path.join(home, "state") };
  const code = execFileSync("node", [cli, "--code"], { env, encoding: "utf8" }).trim();
  const p = spawn("node", [cli, dir, ...(command ? ["--command", command] : [])], { env, stdio: ["ignore", "pipe", "pipe"] });
  process.on("exit", () => { p.kill("SIGTERM"); });
  let out = ""; p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d));
  await until(async () => /Press Ctrl/.test(out), 8000);
  return { dir, home, code, git, output: () => out, read: async (f) => (await import("node:fs")).readFileSync(path.join(dir, f), "utf8"),
    write: (f, t) => writeFileSync(path.join(dir, f), t),
    stop: async () => { p.kill("SIGINT"); await new Promise((r) => { p.on("exit", r); setTimeout(r, 4000); }); p.kill("SIGKILL"); rmSync(home, { recursive: true, force: true }); } };
}
export const FAKE = fileURLToPath(new URL("../companion/test/fake-agent.mjs", import.meta.url));

/** Add `app` and `rpc` helpers to an extension page. */
export const helpers = (page) => page.eval(() => {
  window.app = async (method, params = {}) => { const r = await chrome.runtime.sendMessage({ type: "APP", method, params }); if (!r?.ok) throw new Error(r?.error ?? "none"); return r.data; };
  window.rpc = (method, params = {}) => app("companion.rpc", { method, params });
  window.events = []; chrome.runtime.onMessage.addListener((m) => { if (m.type === "APP_EVENT") events.push(m); });
  // A field by the name a person reads.
  window.field = (name) => [...document.querySelectorAll("input, textarea, button[role=combobox], button[aria-haspopup=listbox]")].find((x) => x.offsetParent && (x.getAttribute("aria-label") === name || [...(x.labels ?? [])].some((l) => l.innerText.trim() === name || l.textContent.trim() === name)));
  window.wait = async (fn, ms = 10000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await new Promise((r) => setTimeout(r, 80)); } };
  window.turn = async (prompt, context) => { const { thread } = await rpc("chat.send", { agent, mode: "full", prompt, context }); return wait(async () => { const t = (await rpc("chat.threads")).find((x) => x.id === thread); const l = t.turns.at(-1); return l.status !== "running" && { ...l, thread }; }); };
});

/** The page the user is looking at. Managed tabs can share its address. */
export async function visible(b, url) {
  return until(async () => {
    const { targetInfos } = await b.send("Target.getTargets");
    for (const i of targetInfos.filter((t) => t.type === "page" && t.url === url)) {
      const t = await b.attach((x) => x.targetId === i.targetId);
      if (await t.eval(() => document.visibilityState === "visible")) return t;
    }
    return null;
  }, 6000);
}

/** Open the canvas and add ways to use it like a person would. */
export async function canvas(b, query = "", size = { width: 1500, height: 900 }) {
  await b.sw.eval(async (q) => { await chrome.tabs.create({ url: chrome.runtime.getURL("canvas.html") + q }); }, query);
  const ui = await b.attach((t) => t.type === "page" && t.url.includes("canvas.html"));
  const errs = []; await ui.send("Runtime.enable");
  b.on((m) => { if (m.method === "Runtime.exceptionThrown") errs.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); });
  await ui.send("Emulation.setDeviceMetricsOverride", { ...size, deviceScaleFactor: 1, mobile: false });
  await helpers(ui);
  await ui.eval(() => {
    window.btn = (t, root = document) => [...root.querySelectorAll("button, summary")].find((x) => (x.innerText.trim() === t || x.getAttribute("aria-label") === t) && !x.disabled && x.offsetParent);
    window.press = async (t, ms = 8000) => { const x = await wait(async () => btn(t), ms); if (!x) throw new Error(`no button "${t}" in: ${document.querySelector(".cv-right")?.innerText.slice(0, 600)}`); x.click(); await new Promise((r) => setTimeout(r, 40)); };
    window.fill = async (name, v) => { const x = await wait(async () => field(name)); if (!x) throw new Error(`no field ${name}`); x.focus(); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(x), "value").set.call(x, v); x.dispatchEvent(new Event("input", { bubbles: true })); await new Promise((r) => setTimeout(r, 40)); x.blur(); };
    window.at = (id, fx = 0.5, fy = 0.5) => { const r = document.querySelector(`[data-node="${id}"]`).getBoundingClientRect(); return { x: r.left + r.width * fx, y: r.top + r.height * fy, w: r.width, h: r.height }; };
    window.frameDoc = (id) => document.querySelector(`[data-node="${id}"] iframe:last-of-type`)?.contentDocument;
    window.has = (t, ms) => wait(async () => document.body.innerText.includes(t), ms);
  });
  const mouse = (type, x, y, o = {}) => ui.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...o });
  const click = async (x, y, o = {}) => { await mouse("mouseMoved", x, y, { button: "none", buttons: 0 }); await mouse("mousePressed", x, y, o); await mouse("mouseReleased", x, y, o); await sleep(60); };
  const drag = async (x, y, x2, y2, o = {}) => { await mouse("mouseMoved", x, y, { button: "none", buttons: 0 }); await mouse("mousePressed", x, y, o); for (let i = 1; i <= 5; i++) await mouse("mouseMoved", x + ((x2 - x) * i) / 5, y + ((y2 - y) * i) / 5, o); await mouse("mouseReleased", x2, y2, o); await sleep(80); };
  const key = async (k, o = {}) => { const code = o.code ?? (/^[a-z]$/i.test(k) ? `Key${k.toUpperCase()}` : k), vk = o.vk ?? (k.length === 1 ? k.toUpperCase().charCodeAt(0) : { Enter: 13, Escape: 27, Delete: 46, Backspace: 8, ArrowRight: 39, ArrowLeft: 37 }[k]); for (const type of ["rawKeyDown", "keyUp"]) await ui.send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, modifiers: o.modifiers ?? 0 }); await sleep(60); };
  const shot = async (n) => { if (!process.env.SHOTS) return; const fs = await import("node:fs"); fs.mkdirSync(process.env.SHOTS, { recursive: true }); const r = await ui.send("Page.captureScreenshot"); fs.writeFileSync(`${process.env.SHOTS}/${n}.png`, Buffer.from(r.data, "base64")); };
  return { ui, errs, click, drag, key, shot, mouse };
}

/** Pair, add the scripted agent, start a session. Run in an extension page. */
export const session = (ui, code, mode = "worktree") => ui.eval(async (code, fake, mode) => {
  await app("companion.pair", { code });
  const l = await rpc("agents.add", { command: "node", args: [fake], label: "Fake" });
  window.agent = l.find((a) => a.name === "Fake").id;
  await chrome.storage.local.set({ agentChoice: { choice: { agent }, mode: "full" } });
  window.info = await rpc("workspace.start", { mode, consent: true });
  const url = (id) => info.workspaces.find((w) => w.id === id).server.url;
  return { info, after: url(info.active), before: url("checkout") };
}, code, FAKE, mode);
