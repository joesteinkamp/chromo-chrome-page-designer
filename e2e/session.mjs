// Before/After with a real companion: pairing, hold B, drafts, Keep, in-place.
import { FAKE, browser, check, deadline, finish, helpers, project, sleep, until, visible } from "./util.mjs";
deadline(58_000);
const mode = process.argv[2] ?? "worktree";
const [p, b] = await Promise.all([project(), browser()]);
await b.sw.eval(async () => { await chrome.tabs.create({ url: chrome.runtime.getURL("canvas.html") }); });
const ui = await b.attach((t) => t.type === "page" && t.url.includes("canvas.html"));
await helpers(ui);
const bad = await ui.eval(async () => [(await app("companion.pair", { code: "0".repeat(64) })).state, await app("companion.pair", { code: "nope" }).catch((e) => e.message)]);
check("a wrong code is refused and named", bad[0] === "wrong-code" && /pairing code/.test(bad[1]), bad);
const st = await ui.eval(async (c) => app("companion.pair", { code: c }), p.code);
check("pairs with the code from npx chromo", st.state === "connected" && st.name === "app", st);
const info = await ui.eval(async (fake, mode) => { const l = await rpc("agents.add", { command: "node", args: [fake], label: "Fake" }); window.agent = l.find((a) => a.name === "Fake").id; return rpc("workspace.start", { mode, consent: true }); }, FAKE, mode);
const ws = (id) => info.workspaces.find((w) => w.id === id);
const afterUrl = ws(info.active).server.url, beforeUrl = ws("checkout").server.url;
check(`${mode} session starts`, info.mode === mode && (mode === "worktree") === (afterUrl !== beforeUrl), info);

const tab = await b.sw.eval(async (u) => open_(u), afterUrl + "/");
const page = await visible(b, afterUrl + "/");
await page.eval(() => scrollTo(0, 1200));
check("Before becomes ready by itself", await ui.eval(() => wait(async () => events.some((e) => e.event === "before" && e.data.status === "ready"))));

// A draft on the page, sent to the agent, becomes code.
await b.sw.eval(async (id) => { await chrome.tabs.sendMessage(id, { type: "ACTIVATE" }); await chrome.tabs.sendMessage(id, { type: "SELECT_ELEMENT", selector: "#t" }); chrome.tabs.sendMessage(id, { type: "APPLY_STYLE", property: "color", value: "blue" }).catch(() => {}); await sleep(300); }, tab);
check("the draft shows on the page", (await page.eval(() => getComputedStyle(t).color)) === "rgb(0, 0, 255)");
await page.send("Page.bringToFront");
const t1 = await ui.eval(() => turn("set color:red to color:green in index.html", { url: "x", changes: "color: blue" }));
check("the agent edits the file", t1?.status === "done" && t1.files[0]?.path === "index.html", t1);
const color = await until(async () => { const c = await (await visible(b, afterUrl + "/")).eval(() => getComputedStyle(document.getElementById("t")).color); return c === "rgb(0, 128, 0)" && c; }, 8000);
check("the draft is cleared and the real change shows", color === "rgb(0, 128, 0)", color);

const page2 = await visible(b, afterUrl + "/");
await page2.send("Page.bringToFront"); await page2.eval(() => scrollTo(0, 1200));
const key = (type, x = {}) => page2.send("Input.dispatchKeyEvent", { type, code: "KeyB", key: "b", windowsVirtualKeyCode: 66, ...x });
await until(async () => (await ui.eval(() => app("before.info"))).status === "ready");
await sleep(300);
await key("keyDown");
const frame = await until(async () => { const f = await b.attach((t) => t.type === "iframe" && t.url.includes("before.html")); return f.eval(() => { const d = document.querySelector("iframe")?.contentDocument; const el = d?.getElementById("t"); return el && document.querySelector("iframe").style.opacity === "1" && { color: d.defaultView.getComputedStyle(el).color, y: d.defaultView.scrollY, w: innerWidth }; }); }, 5000);
const w = await page2.eval(() => document.documentElement.clientWidth);
check("holding B shows the old page at the same scroll and width", frame?.color === "rgb(255, 0, 0)" && frame.y === 1200 && Math.abs(frame.w - w) < 20, { frame, w });
await key("keyUp");
check("releasing B returns to After without a reload", (await page2.eval(() => !document.querySelector(".__pd-before") && scrollY)) === 1200);
await page2.eval(() => document.getElementById("i").focus());
await key("keyDown", { text: "b" }); await key("keyUp");
check("B still types in a field", (await page2.eval(() => document.getElementById("i").value)) === "b");

await b.sw.eval(async (id, u) => { await chrome.tabs.update(id, { url: u, active: true }); }, tab, afterUrl + "/two");
if (mode === "worktree") {
  check("Before follows to the next page", await ui.eval((u) => wait(async () => { const i = await app("before.info"); return i.status === "ready" && i.url === u; }), beforeUrl + "/two"));
  p.write("two.html", '<h1 id="t">Edited in my editor</h1>');
  check("editing the checkout refreshes Before", await ui.eval((u) => wait(async () => { const o = await new Promise((ok) => { const r = indexedDB.open("chromo-snapshots", 1); r.onsuccess = () => { const g = r.result.transaction("pages").objectStore("pages").get(`before:${u}`); g.onsuccess = () => ok(g.result); }; }); return o?.html.includes("Edited in my editor"); }), beforeUrl + "/two"));
  p.git("checkout", "-q", "two.html");
  const k = await ui.eval(() => rpc("workspace.keep"));
  check("Keep lands in the checkout, uncommitted", k.ok && (await p.read("index.html")).includes("color:green") && /M index.html/.test(p.git("status", "--short")), k);
} else {
  const i = await until(async () => { const x = await ui.eval(() => app("before.info")); return x.status === "missing" && x; });
  check("a page not opened before the first edit says so", /not opened before/.test(i?.error ?? ""), i);
}
const end = await ui.eval(() => rpc("workspace.discard"));
check("session closes and Before turns off", end.mode === "none" && (await ui.eval(() => app("before.info"))).status === "off" && p.git("worktree", "list").trim().split("\n").length === 1, end);
await b.close(); await p.stop(); finish();
