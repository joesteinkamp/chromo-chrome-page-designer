// Review comments: a teammate on Git, a reviewer with only the extension.
import http from "node:http"; import { execFileSync } from "node:child_process"; import path from "node:path"; import { readFileSync } from "node:fs";
import { FAKE, browser, check, deadline, finish, helpers, project, sleep, until, visible } from "./util.mjs";
deadline(58_000);
const canvas = JSON.stringify({ version: 1, name: "Site", allowedOrigins: [], nodes: [{ id: "home", type: "page", route: "/" }, { id: "idea", type: "frame", width: 100, height: 100 }] });
const [p, b, r] = await Promise.all([project({ "index.html": '<h1 class="title big" style="color:red">Hello</h1><h1>Other</h1>', "design/home.canvas.json": canvas }), browser(), browser({ args: ["--host-resolver-rules=MAP app.example.test 127.0.0.1"] })]);
const bare = path.join(p.home, "remote.git");
execFileSync("git", ["clone", "-q", "--bare", p.dir, bare]); p.git("remote", "add", "origin", bare);

// The deployed app, behind a sign-in cookie.
const srv = http.createServer((q, s) => {
  const u = q.url.split("?")[0], me = /sid=1/.test(q.headers.cookie ?? "");
  if (u === "/login") { s.setHeader("set-cookie", "sid=1; Path=/; HttpOnly"); s.setHeader("content-type", "text/html"); return s.end("in"); }
  if (!me) { s.statusCode = 302; s.setHeader("location", "/login"); return s.end(); }
  if (u === "/chromo.json") return s.end(JSON.stringify({ chromo: 1, repo: "https://git.example.com/a/b.git", canvas: "design/home.canvas.json", canvasUrl: "/chromo/home.json", version: "abc123" }));
  if (u === "/evil.json") return s.end("{}");
  if (u === "/chromo/home.json") return s.end(canvas.replace('"allowedOrigins":[]', `"allowedOrigins":["${site}"]`));
  s.setHeader("content-type", "text/html"); s.end(`<body style="margin:0"><h1 class="title big" style="margin:200px 0 0 40px;width:300px;height:60px">Hello</h1><input value="4242"></body>`);
});
await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
const site = `http://app.example.test:${srv.address().port}`;

const open = async (x) => { await x.sw.eval(async () => { await chrome.tabs.create({ url: chrome.runtime.getURL("canvas.html") }); }); const ui = await x.attach((t) => t.type === "page" && t.url.includes("canvas.html")); await helpers(ui); return ui; };
const [ui, rv] = await Promise.all([open(b), open(r)]);

// --- Reviewer with only the extension ---
await r.sw.eval(async (u) => { await open_(u + "/login"); await open_(u + "/?customer=SECRETID"); }, site);
const page = await visible(r, site + "/?customer=SECRETID");
const ptr = await rv.eval(() => app("site.check"));
check("chromo.json is found with the reviewer's sign-in, unconfirmed", ptr?.repo.includes("git.example.com") && ptr.confirmed === false, ptr);
const early = await rv.eval((o) => app("site.canvas", { origin: o }), site);
check("no canvas before the reviewer agrees", early.doc === null, early);
await rv.eval(() => app("site.confirm", { yes: true }));
const cv = await rv.eval((o) => app("site.canvas", { origin: o }), site);
check("the published canvas opens without npx chromo", cv.doc?.nodes.length === 2 && cv.via === "site", cv);
await rv.eval(() => app("comments.name", { name: "Reviewer" }));
await rv.eval(() => app("comments.view", {}));
await rv.eval(() => app("comments.place", { on: true }));
const click = async (pg, x, y) => { for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await pg.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); };
await click(page, 190, 230); await sleep(150);
await page.send("Input.insertText", { text: "Make this calmer" });
await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 4 });
const v = await rv.eval(() => wait(async () => { const x = await app("comments.view", {}); return x.threads.length && x; }));
const a = v?.threads[0]?.anchor;
check("a click pins a comment to the element", a?.fingerprint.tag === "h1" && Math.abs(a.offset.x - 0.5) < 0.02 && a.version === "abc123", v);
check("the query string is not stored", a?.path === "/" && !JSON.stringify(v).includes("SECRETID"));
const file = await rv.eval(() => app("comments.export", {}));
check("export produces a comments file", /\.chromo-comments\.json$/.test(file.name) && file.text.includes("Make this calmer"), file.name);

// --- Teammate with Git ---
await ui.eval((c) => app("companion.pair", { code: c }), p.code);
await ui.eval(async (fake) => { const l = await rpc("agents.add", { command: "node", args: [fake], label: "Fake" }); window.agent = l.find((x) => x.name === "Fake").id; window.info = await rpc("workspace.start", { mode: "worktree", consent: true }); }, FAKE);
const after = await ui.eval(() => info.workspaces.find((w) => w.id === info.active).server.url);
await b.sw.eval((u) => open_(u), after + "/");
const imp = await ui.eval((t) => app("comments.import", { text: t }), file.text);
const again = await ui.eval((t) => app("comments.import", { text: t }), file.text);
check("a teammate imports it once", imp.added === 1 && again.added === 0, { imp, again });
const pushed = await until(async () => { const l = execFileSync("git", ["-C", bare, "ls-tree", "-r", "--name-only", "chromo/comments"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); return l.trim(); });
check("it is pushed to chromo/comments", !!pushed, pushed);
check("nothing is left unsent", await ui.eval(() => wait(async () => (await app("comments.view", {})).unsent === 0)), await ui.eval(() => app("comments.view", {})));
const tid = v.threads[0].id;
const rev = await until(async () => (await ui.eval((t) => app("comments.reveal", { thread: t }), tid)).found, 4000);
check("the pin finds the same element on localhost", rev === true, rev);
await ui.eval(async (t) => { await app("comments.fixing", { thread: t }); await turn("set color:red to color:green in index.html"); await rpc("workspace.keep"); }, tid);
const done = await ui.eval(() => wait(async () => { const x = await app("comments.view", {}); return x.threads[0].resolved && x.threads[0]; }));
check("keeping the fix resolves the comment", /index\.html/.test(done?.resolvedRef ?? ""), done);
check("main has no comment commits", p.git("log", "--oneline").trim().split("\n").length === 1);
srv.close(); await Promise.all([b.close(), r.close(), p.stop()]); finish();
