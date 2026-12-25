// A real Next.js 16, React 19 and Tailwind v4 app: live props, source places, theme, Before and After.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { cloneTree } from "../companion/dist/workspaces.js";
import { FAKE, browser, check, deadline, finish, helpers, project, sleep, until, visible } from "./util.mjs";

const DEPS = { next: "^16", react: "^19", "react-dom": "^19", tailwindcss: "^4", "@tailwindcss/postcss": "^4", postcss: "^8", typescript: "^5", "@types/react": "^19", "@types/react-dom": "^19", "@types/node": "^24" };

/** The app's dependencies are installed once, outside this repository. */
const cache = process.env.CHROMO_NEXT_APP ?? path.join(tmpdir(), "chromo-next-fixture");
if (!["next", "react", "tailwindcss", "@tailwindcss/postcss", "typescript"].every((d) => existsSync(path.join(cache, "node_modules", d, "package.json")))) {
  console.log(`installing Next.js into ${cache} (once)`);
  mkdirSync(cache, { recursive: true });
  writeFileSync(path.join(cache, "package.json"), JSON.stringify({ name: "chromo-next-fixture", private: true, dependencies: DEPS }));
  execFileSync("npm", ["install", "--no-audit", "--no-fund"], { cwd: cache, stdio: "inherit" });
}
deadline(170_000);

const FILES = {
  "package.json": JSON.stringify({ name: "next-app", private: true, scripts: { dev: "next dev" }, dependencies: DEPS }, null, 2),
  ".gitignore": "node_modules\n/.next/\n",
  "tsconfig.json": JSON.stringify({
    compilerOptions: { target: "ES2017", lib: ["dom", "dom.iterable", "esnext"], allowJs: true, skipLibCheck: true, strict: true, noEmit: true, esModuleInterop: true, module: "esnext", moduleResolution: "bundler", resolveJsonModule: true, isolatedModules: true, jsx: "react-jsx", incremental: true, plugins: [{ name: "next" }] },
    include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts", ".next/dev/types/**/*.ts"], exclude: ["node_modules"],
  }, null, 2) + "\n",
  "postcss.config.mjs": 'export default { plugins: { "@tailwindcss/postcss": {} } };\n',
  "src/app/globals.css": '@import "tailwindcss";\n\n@theme {\n  --color-brand: oklch(0.62 0.21 259);\n  --radius-card: 10px;\n}\n',
  "src/app/layout.tsx": `import "./globals.css";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`,
  "src/app/page.tsx": `import { ActionButton } from "../components/ActionButton";

export default function Home() {
  return (
    <main>
      <h1 id="ssr-title" className="text-brand p-4 rounded-sm">Server Home</h1>
      <ActionButton variant="primary" />
      <a href="/pricing">Pricing</a>
      <span className="text-red-500" data-source-loc="src/app/page.tsx:9:7">Note</span>
    </main>
  );
}
`,
  "src/components/ActionButton.tsx": `"use client";
import { useState } from "react";

export function ActionButton({ variant }: { variant: "primary" | "ghost" }) {
  const [count, setCount] = useState(0);
  return (
    <button id="action-btn" onClick={() => setCount(count + 1)} className={variant === "primary" ? "bg-brand text-white px-4 py-2 rounded-card" : "bg-transparent text-brand px-4 py-2 rounded-xs"}>
      Pressed {count}
    </button>
  );
}
`,
  "src/app/pricing/page.tsx": `export default function Pricing() {
  return <h1 id="pricing" className="text-brand p-4">Pricing</h1>;
}
`,
};

process.env.NEXT_TELEMETRY_DISABLED = "1";
const log = path.join(tmpdir(), `chromo-next-agent-${process.pid}.log`);
process.env.FAKE_LOG = log;
process.on("exit", () => { try { execFileSync("rm", ["-f", log]); } catch {} });

const [p, b] = await Promise.all([project(FILES, { command: null, defaults: false }), browser()]);
await cloneTree(path.join(cache, "node_modules"), path.join(p.dir, "node_modules"));
await b.sw.eval(async () => { await chrome.tabs.create({ url: chrome.runtime.getURL("canvas.html") }); });
const ui = await b.attach((t) => t.type === "page" && t.url.includes("canvas.html"));
await helpers(ui);
const info = await ui.eval(async (code, fake) => {
  await app("companion.pair", { code });
  const l = await rpc("agents.add", { command: "node", args: [fake], label: "Fake" });
  window.agent = l.find((a) => a.name === "Fake").id;
  return rpc("workspace.start", { mode: "worktree", consent: true });
}, p.code, FAKE);
const ws = (id) => info.workspaces.find((w) => w.id === id);
const after = ws(info.active).server.url, before = ws("checkout").server.url;
check("a second Next.js 16 server runs from a worktree on its own port", after !== before && info.devCommand === "npm run dev" && existsSync(path.join(ws(info.active).path, "node_modules/next/package.json")), info);
const routes = await ui.eval(() => rpc("project.routes"));
check("app routes are found", routes.includes("/") && routes.includes("/pricing"), routes);

// The first visit compiles the page.
await until(async () => (await fetch(after + "/")).ok, 60_000);
const tab = await b.sw.eval(async (u) => open_(u), after + "/");
const send = (message) => b.sw.eval(async (id, m) => chrome.tabs.sendMessage(id, m, { frameId: 0 }), tab, message);
/** For messages the page never answers. */
const tell = async (message) => { await b.sw.eval(async (id, m) => { chrome.tabs.sendMessage(id, m, { frameId: 0 }).catch(() => {}); await sleep(250); }, tab, message); };
let page = await visible(b, after + "/");
const hydrated = () => until(async () => page.eval(() => Object.keys(document.getElementById("action-btn") ?? {}).some((k) => k.startsWith("__reactFiber"))), 30_000);
await hydrated();
const active = () => until(async () => (await send({ type: "ACTIVATE" }))?.isActive, 10_000);
await active();
// Our React hook only takes part in a load that starts after it was registered.
await until(() => b.sw.eval(async () => (await chrome.scripting.getRegisteredContentScripts()).some((s) => s.id.startsWith("react-hook-"))), 8000);
await page.send("Page.reload"); await sleep(800);
page = await visible(b, after + "/");
await hydrated(); await active();

const select = async (selector) => {
  await b.sw.eval(async () => { log.length = 0; });
  await send({ type: "SELECT_ELEMENT", selector });
  await sleep(1500);
  return b.sw.eval(async () => log.filter((m) => m.type === "ELEMENT_SELECTED").at(-1)?.data);
};
const changes = async () => (await send({ type: "GET_CHANGES" })).changes;
const look = () => page.eval(() => { const x = document.getElementById("action-btn"), s = getComputedStyle(x); return { bg: s.backgroundColor, cls: x.className }; });

// --- Live props ---
const button = await select("#action-btn");
const was = await look();
const applied = await send({ type: "APPLY_PROP", framework: "react", componentName: "ActionButton", propName: "variant", propValue: "ghost", propType: "string" });
const now = await until(async () => { const x = await look(); return x.cls.includes("rounded-xs") && x; }, 5000);
check("a prop change re-renders the live component", applied?.applied === true && now && now.bg !== was.bg, { applied, was, now: await look() });
const recorded = await changes();
check("and is recorded once, from the old value to the new", recorded.length === 1 && recorded[0].type === "prop" && recorded[0].from === "primary" && recorded[0].to === "ghost", recorded);
const none = await send({ type: "APPLY_PROP", framework: "react", componentName: "Nope", propName: "variant", propValue: "primary", propType: "string" });
check("a component that is not there fails and records nothing", none?.applied === false && (await changes()).length === 1, { none, changes: await changes() });
await tell({ type: "UNDO_ALL" });
await until(async () => (await look()).cls.includes("rounded-card"), 5000);
await tell({ type: "CLEAR_CHANGES" });

// --- Source places ---
const c = button?.componentInfo;
check("a client component resolves to its own file", c?.componentName === "ActionButton" && /components\/ActionButton\.tsx$/.test(c.sourceFile) && c.sourceLine === 7, c);
const picked = async (selector) => (await send({ type: "PD2", cmd: "pick", selector })).data;
const said = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.prompt).map((l) => l.prompt) : []);
const promptFor = async (context) => { await ui.eval((ctx) => turn("look at this", ctx), context); return said().at(-1) ?? ""; };
const buttonPrompt = await promptFor((await picked("#action-btn")).context);
check("the agent is told where it is used, in the Server Component",
  /Likely source: src\/components\/ActionButton\.tsx:7/.test(buttonPrompt) && /Used at: src\/app\/page\.tsx:7/.test(buttonPrompt), buttonPrompt.slice(0, 700));
const title = await select("#ssr-title");
const compiled = /\.next|chunks|file:|Server\//;
const t = title?.componentInfo;
check("a Server Component never offers a compiled file", t && !compiled.test(t.sourceFile ?? "") && !compiled.test(t.callSiteFile ?? ""), t);
const titlePrompt = await promptFor((await picked("#ssr-title")).context);
const hint = titlePrompt.match(/Likely source: (.*)/)?.[1] ?? "";
check("and the agent gets its real source line", hint === "src/app/page.tsx:6", titlePrompt.slice(0, 700));

// --- Tailwind v4 ---
const { tokens } = await send({ type: "GET_PAGE_TOKENS" });
const brand = tokens.find((x) => x.name === "--color-brand");
check("theme colors in @layer theme are tokens", /oklch|lab|#|rgb/.test(brand?.value) && tokens.some((x) => x.name === "--color-red-500") && title.designTokens.some((x) => x.name === "--color-brand"), { brand, names: tokens.map((x) => x.name), design: title.designTokens });
check("authored values come through @layer utilities", title.authoredStyles.color === "var(--color-brand)" && title.cssVariables?.color === "var(--color-brand)" && button.cssVariables?.["background-color"] === "var(--color-brand)", { title: title.cssVariables, button: button.cssVariables });
const suggested = {};
for (const [px, selector] of [["2px", "#action-btn"], ["4px", "#action-btn"], ["10px", "#ssr-title"]]) {
  await select(selector);
  await tell({ type: "APPLY_STYLE", property: "border-radius", value: px });
  const x = (await changes()).find((y) => y.property === "border-radius");
  suggested[px] = { add: x?.tailwindAdd, remove: x?.tailwindRemove };
  await tell({ type: "UNDO_ALL" }); await tell({ type: "CLEAR_CHANGES" });
}
check("radius changes suggest Tailwind v4 classes, the theme's own included",
  suggested["2px"].add === "rounded-xs" && suggested["4px"].add === "rounded-sm" && suggested["10px"].add === "rounded-card", suggested);
check("and name the theme class they replace", suggested["2px"].remove === "rounded-card", suggested);
await select("#action-btn");
await tell({ type: "APPLY_STYLE", property: "background-color", value: "rgb(255, 255, 255)" });
const fill = (await changes()).find((y) => y.property === "background-color");
check("a fill change names the theme color it replaces", fill?.tailwindAdd === "bg-white" && fill.tailwindRemove === "bg-brand", fill);
await tell({ type: "UNDO_ALL" });
check("undo leaves no inline style behind", !(await page.eval(() => document.getElementById("action-btn").getAttribute("style"))), await page.eval(() => document.getElementById("action-btn").getAttribute("style")));
await tell({ type: "CLEAR_CHANGES" });

// --- Before and After ---
check("Before becomes ready by itself", await ui.eval((u) => wait(async () => (await app("before.info")).status === "ready" && (await app("before.info")).url === u, 40_000), before + "/"));
const shot = await ui.eval(async (key) => {
  const snap = await new Promise((ok) => { const r = indexedDB.open("chromo-snapshots", 1); r.onsuccess = () => { const g = r.result.transaction("pages").objectStore("pages").get(key); g.onsuccess = () => ok(g.result); }; });
  const f = document.createElement("iframe");
  f.setAttribute("sandbox", "allow-same-origin");
  f.style.cssText = "position:fixed;left:0;top:0;width:1000px;height:700px";
  f.srcdoc = snap.html;
  document.body.append(f);
  await new Promise((r) => (f.onload = r));
  const style = (id) => { const s = f.contentWindow.getComputedStyle(f.contentDocument.getElementById(id)); return [s.color, s.backgroundColor, s.paddingTop, s.paddingLeft, s.borderTopLeftRadius]; };
  const out = { title: style("ssr-title"), button: style("action-btn"), html: snap.html };
  f.remove();
  return out;
}, `before:${before}/`);
const live = await page.eval(() => Object.fromEntries(["ssr-title", "action-btn"].map((id) => { const s = getComputedStyle(document.getElementById(id)); return [id, [s.color, s.backgroundColor, s.paddingTop, s.paddingLeft, s.borderTopLeftRadius]]; })));
check("the snapshot keeps Tailwind's colors, padding and corners", JSON.stringify(shot.title) === JSON.stringify(live["ssr-title"]) && JSON.stringify(shot.button) === JSON.stringify(live["action-btn"]), { live, title: shot.title, button: shot.button });
check("the snapshot holds no source places or disk paths", !/data-source-loc|data-pd-detect/.test(shot.html) && !shot.html.includes(p.home) && !/<script/i.test(shot.html), shot.html.match(new RegExp(`.{80}(data-source-loc|${p.home}|<script).{80}`, "i"))?.[0]);

await b.sw.eval(async (id) => { await chrome.tabs.update(id, { active: true }); }, tab);
await page.send("Page.bringToFront");
await page.eval(() => { window.__loaded = "once"; });
await select("#ssr-title");
await tell({ type: "APPLY_STYLE", property: "color", value: "rgb(1, 2, 3)" });
check("the draft shows on the page", (await page.eval(() => getComputedStyle(document.getElementById("ssr-title")).color)) === "rgb(1, 2, 3)");
const context = (await picked("#ssr-title")).context;
await ui.eval(() => { events.length = 0; });
const done = await ui.eval((ctx) => turn("set text-brand to text-red-500 in src/app/page.tsx", ctx), context);
check("the agent edits the Server Component", done?.status === "done" && done.files.length === 1 && done.files[0].path === "src/app/page.tsx", done);
const code = await ui.eval(() => wait(async () => events.find((e) => e.event === "companion" && e.data.event === "code-changed")?.data.data));
check("Next.js is left to hot reload", code?.needsReload === false, code);
const settled = await until(async () => page.eval(() => { const x = document.getElementById("ssr-title"); return x.classList.contains("text-red-500") && !x.style.color && { color: getComputedStyle(x).color, loaded: window.__loaded }; }), 20_000);
check("the update arrives without a reload and the draft is cleared", settled?.loaded === "once" && settled.color !== "rgb(1, 2, 3)" && (await changes()).length === 0, { settled, changes: await changes() });

await b.sw.eval(async (id, u) => { await chrome.tabs.update(id, { url: u, active: true }); }, tab, after + "/pricing");
check("Before follows to another route", await ui.eval((u) => wait(async () => { const i = await app("before.info"); return i.status === "ready" && i.url === u; }, 40_000), before + "/pricing"));

const diff = await ui.eval(() => rpc("workspace.diff"));
const kept = await ui.eval(() => rpc("workspace.keep"));
const status = p.git("status", "--short").trim().split("\n");
// Next.js writes these two itself in the checkout it serves. Nothing else may appear.
check("Keep adds only the edit, with no generated files", kept.ok && JSON.stringify(kept.files) === '["src/app/page.tsx"]' && !/next-env|AGENTS\.md|\.next\//.test(diff.patch) && JSON.stringify(status.filter((l) => !["?? next-env.d.ts", "?? AGENTS.md"].includes(l))) === JSON.stringify(["M src/app/page.tsx"]) && (await p.read("src/app/page.tsx")).includes("text-red-500"), { kept, status, files: diff.files });
const end = await ui.eval(() => rpc("workspace.discard"));
check("the session closes and the worktree is removed", end.mode === "none" && p.git("worktree", "list").trim().split("\n").length === 1, end);
await b.close(); await p.stop(); finish();
