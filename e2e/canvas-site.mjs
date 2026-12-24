// The canvas for a reviewer with only the extension, and for someone with no project at all.
import http from "node:http";
import { browser, canvas, check, deadline, finish, sleep, until, visible } from "./util.mjs";
deadline(60_000);
let site; const srv = http.createServer((q, s) => {
  const u = q.url.split("?")[0];
  if (u === "/chromo.json") return s.end(JSON.stringify({ chromo: 1, repo: "https://git.example.com/a/b.git", canvasUrl: "/chromo/home.json" }));
  if (u === "/chromo/home.json") return s.end(JSON.stringify({ version: 1, name: "Site", allowedOrigins: [site], nodes: [{ id: "home", type: "page", route: "/", x: 0, y: 0 }, { id: "idea", type: "frame", name: "New idea", x: 1600, y: 0, width: 400, height: 300, style: { background: "url(https://evil.example/x.png)" } }] }));
  s.setHeader("content-type", "text/html"); s.end('<body style="margin:0"><h1 style="margin:200px 0 0 40px;width:300px;height:60px">Hello</h1><input value="4242"></body>');
});
await new Promise((ok) => srv.listen(0, "127.0.0.1", ok)); site = `http://app.example.test:${srv.address().port}`;
const [b, l] = await Promise.all([browser({ args: ["--host-resolver-rules=MAP app.example.test 127.0.0.1"] }), browser()]);

await b.sw.eval(async (u) => { await open_(u + "/"); }, site);
await visible(b, site + "/");
await b.sw.eval(async () => { await chrome.tabs.create({ url: chrome.runtime.getURL("before.html"), active: false }); });
const helper = await b.attach((t) => t.type === "page" && t.url.includes("before.html"));
await helper.eval(async () => { const app = (method, params = {}) => chrome.runtime.sendMessage({ type: "APP", method, params }); await app("site.check"); await app("site.confirm", { yes: true }); await app("comments.name", { name: "Reviewer" }); });
const c = await canvas(b, `?site=${encodeURIComponent(site)}`), { ui } = c;
check("the published canvas opens read-only", await ui.eval(() => wait(async () => /View only/.test(document.body.innerText) && !btn("Rectangle") && !btn("Undo"))), await ui.eval(() => document.body.innerText));
await sleep(700);
check("deployed pages do not load by themselves", await ui.eval(() => document.querySelectorAll(".cv-screen iframe").length === 0 && document.body.innerText.includes("choose Load")));
await c.shot("r1-readonly");
await c.key("Delete"); await ui.eval(() => [...document.querySelectorAll(".cv-layers .cv-name")].find((x) => x.textContent === "/").click()); await c.key("Delete");
check("Delete changes nothing", await ui.eval(() => !!document.querySelector('[data-node="home"]')));
await ui.eval(() => press("Load"));
check("Load draws the page", await ui.eval(() => wait(async () => !!frameDoc("home")?.querySelector("h1"))));
check("typed values are masked", await ui.eval(() => { const v = frameDoc("home").querySelector("input"); return !/4242/.test(v.outerHTML + v.value); }));
check("a deployed picture is not stored", await ui.eval(() => new Promise((ok) => { const r = indexedDB.open("chromo-snapshots", 1); r.onsuccess = () => { if (!r.result.objectStoreNames.length) return ok(true); const g = r.result.transaction("pages").objectStore("pages").getAllKeys(); g.onsuccess = () => ok(g.result.length === 0); }; })));
check("a style cannot load an outside address", await ui.eval(() => !/evil/.test(document.querySelector('[data-node="idea"]').outerHTML)));
await ui.eval(() => press("Fit")); await sleep(200);
await c.key("c"); const q = await ui.eval(() => at("idea")); await c.click(q.x, q.y); await ui.send("Input.insertText", { text: "Nice" }); await c.key("Enter");
check("a reviewer can comment on a design", await ui.eval(() => wait(async () => document.querySelectorAll(".cv-pin").length === 1))); await c.shot("r2-comment");
check("no page errors (reviewer)", !c.errs.length, c.errs);

// No project, no site: still a place to sketch.
const d = await canvas(l);
check("without a project the canvas invites a start", await d.ui.eval(() => has("See your pages side by side"))); await d.shot("n1-empty");
await d.key("f"); await d.drag(300, 200, 600, 400); await sleep(300);
await d.ui.send("Page.reload"); await sleep(900);
check("a sketch is kept in this browser", await until(() => d.ui.eval(() => !!document.querySelector(".cv-frame") && document.body.innerText.includes("Saved in this browser"))));
check("no page errors (sketch)", !d.errs.length, d.errs);
srv.close(); await Promise.all([b.close(), l.close()]); finish();
