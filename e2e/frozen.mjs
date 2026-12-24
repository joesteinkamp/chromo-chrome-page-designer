// Chrome freezes tabs in a collapsed group. Ours must still answer much later.
import http from "node:http";
import { browser, check, deadline, finish, helpers, sleep } from "./util.mjs";
deadline(45_000);
const srv = http.createServer((q, s) => { s.setHeader("content-type", "text/html"); s.end("<h1>Hi</h1>"); });
await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
const port = srv.address().port;
const b = await browser({ args: ["--host-resolver-rules=MAP app.example.test 127.0.0.1"] });
await b.sw.eval(async () => { await chrome.tabs.create({ url: chrome.runtime.getURL("canvas.html") }); });
const ui = await b.attach((t) => t.type === "page" && t.url.includes("canvas.html")); await helpers(ui);
const urls = [`http://localhost:${port}/`, `http://app.example.test:${port}/`];
for (const u of urls) await ui.eval((u) => app("pages.capture", { url: u }), u);
await sleep(5000);
const state = () => b.sw.eval(async () => (await chrome.tabs.query({ url: ["http://localhost/*", "http://app.example.test/*"] })).map((t) => [new URL(t.url).hostname, t.frozen]));
const st = Object.fromEntries(await state());
check("a localhost page stays awake in the collapsed group", st.localhost === false, st);
check("a page that cannot hold a lock does freeze, so the next check is real", st["app.example.test"] === true, st);
for (const u of urls) { const r = await ui.eval((u) => app("pages.pick", { url: u, selector: "h1", pdId: 1 }).then((x) => ({ ok: true }), (e) => ({ error: e.message })), u); check(`${new URL(u).hostname} still answers`, r.ok, r); }
await sleep(400);
check("the group is tucked away again", await b.sw.eval(async () => (await chrome.tabGroups.query({})).every((g) => g.collapsed)));
srv.close(); await b.close(); finish();
