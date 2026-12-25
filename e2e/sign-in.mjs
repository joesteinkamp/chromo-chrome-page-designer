// A deployed app behind company sign-in: another site, redirects, a form that posts itself (SAML) and a strict policy.
import http from "node:http";
import { browser, canvas, check, deadline, finish, sleep, until, visible } from "./util.mjs";
deadline(60_000);
let app, idp, posts = 0; const cookie = (q, n) => new RegExp(`(?:^|; )${n}=1`).test(q.headers.cookie ?? "");
const srv = http.createServer((q, r) => {
  const u = new URL(q.url, "http://x"), host = q.headers.host.split(":")[0]; r.setHeader("content-type", "text/html");
  if (host === "login.idp.test") {
    if (u.pathname === "/signout") { r.setHeader("set-cookie", "idp=; Max-Age=0; Path=/"); return r.end("Signed out"); }
    if (u.pathname === "/signin") { r.setHeader("set-cookie", "idp=1; HttpOnly; Path=/"); return r.end("Signed in"); }
    if (!cookie(q, "idp")) return r.end('<h1 id="wall">Sign in to Example Corp</h1>');
    // What identity providers send back: a page whose form posts itself, here after a moment.
    return r.end(`<h1 id="wait">Signing you in</h1><form method="post" action="${app}/acs"><input type="hidden" name="SAMLResponse" value="s3cret"><input type="hidden" name="RelayState" value="${u.searchParams.get("to")}"></form><script>addEventListener("load",()=>setTimeout(()=>document.forms[0].submit(),400))</script>`);
  }
  if (u.pathname === "/acs") { let b = ""; q.on("data", (d) => (b += d)); q.on("end", () => { posts++; const to = new URLSearchParams(b).get("RelayState"); r.writeHead(303, { "set-cookie": "sid=1; HttpOnly; Path=/; Max-Age=2", location: to }); r.end(); }); return; }
  if (u.pathname === "/chromo.json") return r.end(JSON.stringify({ chromo: 1, repo: "https://git.example.com/a/b.git", canvasUrl: "/home.json" }));
  if (u.pathname === "/home.json") return r.end(JSON.stringify({ version: 1, name: "Site", allowedOrigins: [app], nodes: ["/", "/team"].map((route, i) => ({ id: `p${i}`, type: "page", route, x: i * 1600, y: 0 })) }));
  if (!cookie(q, "sid")) { r.writeHead(302, { location: `${idp}/sso?to=${encodeURIComponent(u.pathname)}` }); return r.end(); }
  r.setHeader("content-security-policy", "default-src 'self'; frame-ancestors 'none'; sandbox allow-scripts allow-same-origin allow-forms"); r.setHeader("x-frame-options", "DENY");
  r.end(`<title>App</title><h1 id="t">Private ${u.pathname}</h1>`);
});
await new Promise((ok) => srv.listen(0, "127.0.0.1", ok)); const { port } = srv.address(); app = `http://app.example.test:${port}`; idp = `http://login.idp.test:${port}`;
const b = await browser({ args: ["--host-resolver-rules=MAP *.test 127.0.0.1"] });
await b.sw.eval(async (u) => { await open_(u); }, `${idp}/signin`);
await b.sw.eval(async (u) => { await open_(u); }, `${app}/`);
const page = await visible(b, `${app}/`);
check("the reviewer signs in as usual", await until(() => page.eval(() => document.getElementById("t")?.textContent === "Private /")));
await b.sw.eval(async () => { await chrome.tabs.create({ url: chrome.runtime.getURL("before.html"), active: false }); });
const h = await b.attach((t) => t.type === "page" && t.url.includes("before.html"));
await h.eval(async () => { const app = (method, params = {}) => chrome.runtime.sendMessage({ type: "APP", method, params }); await app("site.check"); await app("site.confirm", { yes: true }); });
await sleep(2200); // the app's own session has ended; the company's has not
const { ui, errs, shot } = await canvas(b, `?site=${encodeURIComponent(app)}`), was = posts;
await ui.eval(() => press("Load all pages"));
const text = (id) => ui.eval((id) => frameDoc(id)?.body.innerText ?? document.querySelector(`[data-node="${id}"]`)?.innerText, id);
const drawn = await until(async () => { const t = [await text("p0"), await text("p1")]; return t.every((x) => /Private|Sign/.test(x ?? "")) && t; }, 20_000);
await shot("sso");
check("pages sign in again by themselves and the app is drawn, not the sign-in page", drawn?.[0]?.includes("Private /") && drawn[1]?.includes("Private /team"), drawn ?? [await text("p0"), await text("p1")]);
check("they really went through the company's sign-in", posts > was, { posts, was });
await b.sw.eval(async (u) => { await open_(u); }, `${idp}/signout`); await sleep(2200);
await b.sw.eval(async () => { const [t] = await chrome.tabs.query({ url: chrome.runtime.getURL("canvas.html") + "*" }); await chrome.tabs.update(t.id, { active: true }); });
await ui.eval(() => press("Load all pages"));
const asked = await until(async () => { const t = await ui.eval(() => document.body.innerText); return /went to login\.idp\.test/.test(t) && t; }, 20_000);
check("signed out, it says where to sign in and never draws the sign-in page", !!asked && !/Example Corp/.test((await text("p0")) + (await text("p1"))), [await text("p0"), await text("p1")]);
await shot("sso-out");
await ui.eval((u) => app("pages.open", { url: u }), `${app}/team`); await sleep(500);
const wall = await visible(b, `${idp}/sso?to=%2Fteam`);
check("opening it to sign in leaves the sign-in page usable", await wall.eval(() => !!document.getElementById("wall") && !document.querySelector("[class*=__pd-], [id*=__pd-]")), await wall.eval(() => document.documentElement.outerHTML.slice(-600)));
await b.sw.eval(async (u) => { const t = await chrome.tabs.create({ url: u, active: false }); await sleep(500); await chrome.tabs.remove(t.id); }, `${idp}/signin`);
await wall.send("Page.reload");
check("once signed in, the app opens ready to edit", await until(() => b.sw.eval(async (u) => { const [t] = await chrome.tabs.query({ active: true, url: u }); return !!t && (await chrome.tabs.sendMessage(t.id, { type: "GET_STATE" }, { frameId: 0 })).isActive; }, `${app.replace(/:\d+$/, "")}/*`)));
check("no page errors", !errs.length, errs);
await b.close(); srv.close(); finish();
