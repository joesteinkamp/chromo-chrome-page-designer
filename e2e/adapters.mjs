// Names and source places in real Astro and Angular dev servers. CHROMO_ADAPTERS holds the two apps.
import { spawn } from "node:child_process";
import { browser, check, deadline, finish, until } from "./util.mjs";
deadline(60_000);
const dir = process.env.CHROMO_ADAPTERS;
const run = async (cwd, args, url) => { const p = spawn("npx", args, { cwd, stdio: "ignore", detached: true, env: { ...process.env, NG_CLI_ANALYTICS: "false", ASTRO_TELEMETRY_DISABLED: "1" } }); process.on("exit", () => { try { process.kill(-p.pid); } catch {} }); await until(async () => (await fetch(url)).ok, 40000); };
const urls = { astro: "http://localhost:5321/", ng: "http://localhost:5322/" };
const [b] = await Promise.all([browser(), run(`${dir}/astro`, ["astro", "dev", "--port", "5321"], urls.astro), run(`${dir}/ng`, ["ng", "serve", "--port", "5322"], urls.ng)]);
const pick = (url, selector) => b.sw.eval(async (url, selector) => {
  const id = await open_(url); await sleep(1500);
  await chrome.scripting.executeScript({ target: { tabId: id }, files: ["content/main-world-bridge.js"], world: "MAIN" });
  await chrome.scripting.executeScript({ target: { tabId: id }, files: ["content/main.js"] });
  log.length = 0;
  await chrome.tabs.sendMessage(id, { type: "ACTIVATE" }); await chrome.tabs.sendMessage(id, { type: "SELECT_ELEMENT", selector }); await sleep(900);
  const html = (await chrome.scripting.executeScript({ target: { tabId: id }, func: (s) => document.querySelector(s)?.outerHTML.slice(0, 300) + " ng:" + typeof window.ng, args: [selector], world: "MAIN" }))[0].result;
  return { info: log.filter((m) => m.type === "ELEMENT_SELECTED").at(-1)?.data.componentInfo, html };
}, url, selector);
const a = await pick(urls.astro, ".card h2");
check("Astro names the component and its exact line", a.info?.framework === "astro" && a.info.componentName === "Card" && /src\/components\/Card\.astro$/.test(a.info.sourceFile) && a.info.sourceLine === 5, a);
const n = await pick(urls.ng, "h1");
check("Angular names the component", n.info?.framework === "angular" && n.info.componentName === "App", n);
await b.close(); finish();
