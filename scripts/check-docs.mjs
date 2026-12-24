/**
 * Opens every story in light and dark mode and reports any that fail, log an
 * error or draw nothing. Also checks that each component has a page.
 *   npm run docs:check               everything
 *   npm run docs:check -- canvas     pages whose id contains "canvas"
 * Needs CHROMO_CHROME, like the tests in e2e/. SHOTS=<folder> saves pictures.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { build, createServer, preview } from "vite";
import { launch } from "../e2e/cdp.mjs";

const root = new URL("..", import.meta.url).pathname, only = process.argv[2], shots = process.env.SHOTS;
const configFile = `${root}vite.docs.config.ts`;
const loader = await createServer({ configFile, server: { middlewareMode: true, hmr: false }, appType: "custom", optimizeDeps: { noDiscovery: true, include: [] }, logLevel: "error" });
const { pages } = await loader.ssrLoadModule("/catalog.ts");
await loader.close();
let bad = 0;
const fail = (t) => { bad++; console.log(`FAIL ${t}`); };

// Every component that is exported somewhere has to be on a page.
const covered = new Set(pages.flatMap((p) => p.covers ?? [])), exported = new Set();
for (const m of readFileSync(`${root}src/ds/index.ts`, "utf8").matchAll(/^export \{([^}]+)\}/gm)) for (const n of m[1].split(",")) if (!/^\s*type /.test(n)) exported.add(n.trim());
for (const d of ["panel", "panel/controls", "panel/sections", "panel/components", "agent", "canvas", "popup", "options"]) for (const f of readdirSync(`${root}src/${d}`).filter((x) => x.endsWith(".tsx") && x !== "index.tsx"))
  for (const m of readFileSync(`${root}src/${d}/${f}`, "utf8").matchAll(/^export (?:default )?(?:const|function|class) ([A-Z][a-z]\w*)/gm)) exported.add(m[1]);
exported.delete("DesignSystem"); // Wraps every story
for (const x of ["AITab", "TokensTab"]) exported.delete(x); // Not used by the extension
for (const n of exported) if (!covered.has(n)) fail(`${n} has no page`);
for (const n of covered) if (!exported.has(n)) fail(`${n} is listed, but nothing exports it`);

// A development build, so React reports mistakes. Kept away from docs-dist.
const outDir = `${root}node_modules/.cache/docs-check`;
await build({ configFile, mode: "development", build: { outDir }, logLevel: "error" });
const server = await preview({ configFile, build: { outDir }, preview: { port: 0, host: "127.0.0.1" }, logLevel: "error" });
const base = `http://127.0.0.1:${server.httpServer.address().port}/`;
const b = await launch({ ext: `${root}dist` });
const jobs = pages.filter((p) => !only || p.id.includes(only)).flatMap((p) => (p.stories ?? [null]).flatMap((s) => ["dark", "light"].map((mode) => ({ p, s, mode }))));
if (shots) mkdirSync(shots, { recursive: true });

async function worker() {
  const { targetId } = await b.send("Target.createTarget", { url: "about:blank", newWindow: true });
  const { sessionId } = await b.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (m, p) => b.send(m, p, sessionId);
  const run = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
  let errors = [];
  b.on((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
  });
  await send("Runtime.enable"); await send("Page.enable");
  for (let j; (j = jobs.shift());) {
    const { p, s, mode } = j, name = `${p.id}${s ? `/${s.id}` : ""} (${mode})`, [width, height] = s?.size ?? p.size ?? [1000, Math.max(p.height ?? 0, 700)];
    errors = [];
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: mode }] });
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await send("Page.navigate", { url: base + (p.module === "overlay" ? `overlay.html?story=${s.id}` : `frame.html?page=${p.id}${s ? `&story=${s.id}` : ""}`) });
    let state;
    for (let i = 0; i < 140 && !state; i++) { await new Promise((r) => setTimeout(r, 60)); state = await run("document.documentElement?.dataset.story").catch(() => null); }
    await new Promise((r) => setTimeout(r, 250));
    if (state !== "ready") fail(`${name}: ${state ? await run("document.documentElement.dataset.why") : "never finished"}`);
    for (const e of new Set(errors)) if (state === "ready" && p.id !== "crash") fail(`${name} logged: ${e.slice(0, 300)}`);
    if (!(await run("document.body.innerText.trim().length > 0 || !!document.querySelector('svg, input')"))) fail(`${name}: nothing on screen`);
    if (!s) { const wide = await run("document.documentElement.scrollWidth > innerWidth + 1"); if (wide) fail(`${name}: wider than its frame`); }
    if (shots) { const r = await send("Page.captureScreenshot", s ? {} : { captureBeyondViewport: true }); writeFileSync(`${shots}/${p.id}${s ? `--${s.id}` : ""}.${mode}.png`, Buffer.from(r.data, "base64")); }
  }
}
const total = jobs.length;
await Promise.all(Array.from({ length: 10 }, worker));
console.log(`${total} story views, ${exported.size} components, ${bad} problem${bad === 1 ? "" : "s"}`);
process.exit(bad ? 1 : 0);
