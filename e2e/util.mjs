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
