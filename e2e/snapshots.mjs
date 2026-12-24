// Page capture from hidden tabs: fidelity, settling, privacy, tab limits.
import http from "node:http";
import { browser, check, deadline, finish, sleep, until } from "./util.mjs";
deadline(55_000);
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
let version = 1, logins = 0, down = false;
const page = (p) => `<!doctype html><html class="site"><head><title>T${p}</title><meta name="csrf" content="METASECRET"><link rel=stylesheet href="/s.css">
<style>body{margin:0}.hero{height:50vh}.r{opacity:0;transition:opacity .3s}.r.in{opacity:1}@keyframes f{from{opacity:0}to{opacity:1}}.k{animation:f .4s both}</style></head><body>
<h1 class=k id=k onclick="alert(1)">Version ${version}</h1><p class=r id=io>reveal</p><p id=raf style="opacity:0">raf</p><div class=hero id=hero></div>
<img id=img src="/private.png"><x-card id=card></x-card><div id=ad>adopted</div><canvas id=cv width=20 height=20></canvas>
<form><input id=pw type=password><input type=hidden name=csrf value="HIDDENSECRET"><input id=cc autocomplete="cc-number"><input id=name name=nickname><textarea id=ta></textarea></form>
<div data-chromo-mask id=mask>Jane Doe balance</div><div id=scroll style="height:40px;overflow:auto"><div style="height:400px">s</div></div>
<a href="/two?token=QSECRET">two</a><a href="/logout">out</a><div id=more></div>
<script>window.SCRIPTSECRET=1;document.cookie="sid=1";
(function l(n){raf.style.opacity=Math.min(1,n/20);if(n<20)requestAnimationFrame(()=>l(n+1))})(0);
new IntersectionObserver(e=>e.forEach(x=>x.isIntersecting&&x.target.classList.add('in'))).observe(io);
let more_=0;new IntersectionObserver(e=>e.forEach(x=>{if(x.isIntersecting){more_++;more.textContent='loaded '+more_;}})).observe(more);
customElements.define('x-card',class extends HTMLElement{constructor(){super();const r=this.attachShadow({mode:'closed'});r.innerHTML='<style>b{color:rgb(1,2,3)}</style><b>shadow text</b>'}});
const s=new CSSStyleSheet();s.replaceSync('#ad{color:rgb(9,8,7)}');document.adoptedStyleSheets=[s];
document.querySelector('style').sheet.insertRule('#hero{background:rgb(4,5,6)}');
cv.getContext('2d').fillRect(0,0,20,20);
pw.value='PWSECRET';cc.value='4111SECRET';document.getElementById('name').value='Nick';ta.value='typed text';scroll.scrollTop=50;document.getElementById('scroll').scrollTop=50;
</script></body></html>`;
const srv = http.createServer((q, r) => {
  if (down) { r.statusCode = 500; return r.end("boom"); }
  if (q.url === "/s.css") { r.setHeader("content-type", "text/css"); return r.end("#k{color:rgb(10,20,30)}"); }
  if (q.url === "/private.png") { if (/sid=1/.test(q.headers.cookie ?? "")) logins++; r.setHeader("content-type", "image/png"); return r.end(png); }
  r.setHeader("content-type", "text/html"); r.setHeader("content-security-policy", "frame-ancestors 'none'; img-src 'self'"); r.setHeader("x-frame-options", "DENY");
  r.end(page(q.url));
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const port = srv.address().port, u = `http://127.0.0.1:${port}/`, dep = `http://site.test:${port}/`;
const b = await browser({ args: ["--host-resolver-rules=MAP site.test 127.0.0.1"] });
await b.sw.eval(async () => { await chrome.tabs.create({ url: chrome.runtime.getURL("canvas.html") }); });
const cv = await b.attach((t) => t.type === "page" && t.url.includes("canvas.html"));
await cv.eval(() => {
  window.app = async (method, params) => { const r = await chrome.runtime.sendMessage({ type: "APP", method, params }); if (!r?.ok) throw new Error(r?.error ?? "none"); return r.data; };
  window.read = (key) => new Promise((ok) => { const o = indexedDB.open("chromo-snapshots", 1); o.onsuccess = () => { const g = o.result.transaction("pages").objectStore("pages").get(key); g.onsuccess = () => ok(g.result); }; });
  window.draw = async (s) => { const f = document.createElement("iframe"); f.sandbox = "allow-same-origin"; f.style.cssText = `width:${s.width}px;height:${s.height}px`; f.srcdoc = s.html; document.body.append(f); await new Promise((r) => (f.onload = r)); return (window.last = f.contentDocument); };
});
const t0 = Date.now();
const got = await cv.eval(async (u) => { const c = await app("pages.capture", { url: u }); window.s = await read(c.key); return { html: s.html, width: s.width, routes: s.routes, deployed: s.deployed, n: s.html.length }; }, u);
console.log("   capture took", Date.now() - t0, "ms");
const look = await cv.eval(async () => { const d = await draw(s), cs = (i, p) => d.defaultView.getComputedStyle(d.getElementById(i))[p]; const card = d.getElementById("card").shadowRoot?.querySelector("b");
  return { k: cs("k", "opacity"), io: cs("io", "opacity"), raf: cs("raf", "opacity"), link: cs("k", "color"), rule: cs("hero", "backgroundColor"), ad: cs("ad", "color"), hero: cs("hero", "height"), card: card && d.defaultView.getComputedStyle(card).color, img: d.getElementById("img").naturalWidth, cv: d.getElementById("cv").tagName, more: d.getElementById("more").textContent, scroll: d.getElementById("scroll").dataset.pdScroll, nick: d.getElementById("name").value, ta: d.getElementById("ta").value, mask: d.getElementById("mask").textContent, scripts: d.scripts.length }; });
check("CSS animation, scroll reveal and scripted fade are finished in a hidden tab", look.k === "1" && look.io === "1" && look.raf === "1", look);
check("'load more' markers fire once", look.more === "loaded 1", look.more);
check("linked, inserted and adopted styles survive", look.link === "rgb(10, 20, 30)" && look.rule === "rgb(4, 5, 6)" && look.ad === "rgb(9, 8, 7)", look);
check("closed shadow DOM survives", look.card === "rgb(1, 2, 3)", look.card);
check("signed-in images are inlined", look.img === 1 && logins > 0 && !got.html.includes("/private.png"), { look, logins });
check("canvas becomes a picture, scroll offsets kept, vh frozen", look.cv === "IMG" && look.scroll === "0,50" && parseFloat(look.hero) > 100 && !/50vh/.test(got.html), look);
check("scripts, handlers, meta, hidden, password and card values are gone", !/SECRET|onclick|<script|<meta/.test(got.html) && look.scripts === 0, got.html.match(/.{30}(SECRET|onclick|<script|<meta).{20}/)?.[0]);
check("data-chromo-mask hides text", !got.html.includes("Jane") && look.mask.includes("•"));
check("local form text is kept", look.nick === "Nick" && look.ta === "typed text", look);
check("routes found, sign-out skipped", got.routes.includes("/two") && !got.routes.includes("/logout"), got.routes);
const tabs = await b.sw.eval(async () => { const [g] = await chrome.tabGroups.query({}); const t = (await chrome.tabs.query({ groupId: g.id }))[0]; return { title: g.title, collapsed: g.collapsed, auto: t.autoDiscardable, active: t.active }; });
check("tab sits in a collapsed Chromo group", tabs.title === "Chromo" && tabs.collapsed && !tabs.auto && !tabs.active, tabs);

version = 2;
const re = await cv.eval(async (u) => { const c = await app("pages.capture", { url: u, reload: true }); return (await read(c.key)).html.includes("Version 2"); }, u);
check("recapture after a change shows it", re);
down = true;
const err = await cv.eval(async (u) => { const e = await app("pages.capture", { url: u, reload: true }).then(() => null, (e) => e.message); return { e, kept: (await read(`page:${u}`)).html.includes("Version 2") }; }, u);
down = false;
check("a failing page keeps the old picture and reports why", /500/.test(err.e ?? "") && err.kept, err);

const pick = await cv.eval(async (u) => { const id = Number(s.html.match(/<h1 data-pd-id="(\d+)"/)[1]); const c = await app("pages.capture", { url: u, reload: true }); const h = (await read(c.key)).html; const n = Number(h.match(/<h1 data-pd-id="(\d+)"/)[1]); const p = await app("pages.pick", { url: u, pdId: n }); return { sel: p.context.selector, tag: p.data.tag, html: p.context.html }; }, u);
check("selecting on a snapshot finds the real element", pick.tag === "h1" && /k/.test(pick.sel), pick);

const d = await cv.eval(async (u) => { const c = await app("pages.capture", { url: u }); const h = c.snapshot?.html ?? ""; const all = await new Promise((ok) => { const o = indexedDB.open("chromo-snapshots", 1); o.onsuccess = () => { const g = o.result.transaction("pages").objectStore("pages").getAllKeys(); g.onsuccess = () => ok(g.result); }; }); return { sent: !!c.snapshot, nick: h.includes('value="Nick"'), typed: h.includes("typed text"), stored: all.some((k) => k.includes("site.test")) }; }, dep);
check("deployed pages: every form value blank, nothing stored", d.sent && !d.nick && !d.typed && !d.stored, d);

const many = await cv.eval(async (u) => { const r = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => app("pages.capture", { url: `${u}p${i}` }))); return r.filter((x) => x.status === "fulfilled").length; }, u);
const live = await b.sw.eval(async () => { const [g] = await chrome.tabGroups.query({}); return (await chrome.tabs.query({ groupId: g.id })).length; });
check("12 pages captured with at most 8 live tabs", many === 12 && live <= 8, { many, live });

const open = await cv.eval(async (u) => { const h = (await read((await app("pages.capture", { url: u })).key)).html; await app("pages.open", { url: u, pdId: Number(h.match(/<h1 data-pd-id="(\d+)"/)[1]) }); return 1; }, u);
const sel = await until(() => b.sw.eval(() => log.filter((m) => m.type === "ELEMENT_SELECTED").pop()?.data?.tag), 4000);
check("double-click opens the real tab with the element selected", open === 1 && sel === "h1", sel);
const guard = await b.sw.eval(async () => { const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); const [r] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => chrome.runtime.sendMessage({ type: "APP", method: "companion.rpc", params: { method: "agents.list" } }) }); return r.result; });
check("web pages cannot reach the agent channel", guard.ok === false && /Not allowed/.test(guard.error), guard);
await b.close(); srv.close(); await sleep(50); finish();
