/**
 * Records what the real extension reads from the sample page, for the docs
 * site. Run it after a change to ElementData or PageSnapshot:
 *   npm run build && node scripts/docs-fixtures.mjs
 * Needs Chrome for Testing, like the tests in e2e/.
 */
import http from "node:http";
import { readFileSync, writeFileSync } from "node:fs";
import { extname } from "node:path";
import { browser, deadline } from "../e2e/util.mjs";
deadline(50_000);
const dir = new URL("../docs-site/", import.meta.url);
const TYPES = { ".html": "text/html", ".css": "text/css", ".svg": "image/svg+xml" };
const srv = http.createServer((q, r) => {
  try { const f = q.url.split("?")[0].replace(/^\/$/, "/index.html"); const b = readFileSync(new URL(`public/sample${f}`, dir)); r.setHeader("content-type", TYPES[extname(f)] ?? "text/plain"); r.end(b); }
  catch { r.statusCode = 404; r.end(); }
});
await new Promise((r) => srv.listen(4173, "127.0.0.1", r));
const base = "http://127.0.0.1:4173/";
const ELEMENTS = { heading: "h1", button: ".btn-primary", image: ".hero-art", hero: ".hero", card: ".card", grid: ".cards", sticker: ".sticker", paragraph: ".lead" };
const b = await browser();
const record = async (url, want) => {
  const id = await b.sw.eval((u) => open_(u), url);
  const page = await b.attach((t) => t.type === "page" && t.url === url);
  await page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  return b.sw.eval(async (id, want) => {
  await chrome.scripting.executeScript({ target: { tabId: id }, files: ["content/main-world-bridge.js"], world: "MAIN" }).catch(() => {});
  await chrome.scripting.executeScript({ target: { tabId: id }, files: ["content/main.js"] }).catch(() => {});
  await sleep(400);
  const ask = async (m) => { const r = await chrome.tabs.sendMessage(id, { type: "PD2", ...m }, { frameId: 0 }); if (r.error) throw new Error(r.error); return r.data; };
  const picked = {};
  for (const [k, selector] of Object.entries(want)) picked[k] = await ask({ cmd: "pick", selector });
  return { picked, tokens: await ask({ cmd: "tokens" }), snapshot: await ask({ cmd: "capture" }) };
  }, id, want);
};
const home = await record(base, ELEMENTS), care = await record(base + "care.html", {});
const out = { picked: home.picked, tokens: home.tokens, pages: { "/": home.snapshot, "/care": care.snapshot } };
for (const p of Object.values(out.pages)) { p.at = Date.parse("2026-01-15T10:30:00Z"); p.session = "docs"; }
const text = JSON.stringify(out, null, 1).replaceAll(base, "http://localhost:3000/");
writeFileSync(new URL("fixtures/recorded.json", dir), text + "\n");
console.log(Object.entries(out.picked).map(([k, v]) => `${k}: ${v?.data.selector}`).join("\n"), out.tokens.length, text.length);
process.exit(0);
