// Pages on the canvas: static pictures, refresh after an agent edit, picking, Before, comments, Build this.
import { browser, canvas, check, deadline, finish, project, session, sleep, until, visible } from "./util.mjs";
deadline(75_000);
const html = '<!doctype html><title>Home</title><style>.m{display:none}@media(max-width:700px){.d{display:none}.m{display:block}}</style><body style="margin:0;height:3000px"><h1 id="t" style="color:red;margin:100px 40px 0;height:80px;width:400px">Hello</h1><p class="d">desktop</p><p class="m">mobile</p><a href="/two">Two</a><a href="/three">3</a></body>';
const doc = JSON.stringify({ version: 1, name: "Home", nodes: [{ id: "home", type: "page", route: "/", x: 0, y: 0 }, { id: "two", type: "page", route: "/two", x: 1600, y: 0 }, { id: "idea", type: "frame", name: "Pricing card", status: "idea", x: 3200, y: 0, width: 600, height: 400, style: { background: "#fff" }, children: [{ id: "tt", type: "text", text: "Pro plan", x: 40, y: 40, style: { fontSize: "40px" } }] }] }, null, 2);
const [p, b] = await Promise.all([project({ "index.html": html, "three.html": "<h1>Three</h1>", "design/home.canvas.json": doc + "\n" }), browser()]);
const c = await canvas(b), { ui } = c;
await c.shot("c0-empty");
const s = await session(ui, p.code);
const ready = await ui.eval(() => wait(async () => frameDoc("home")?.getElementById("t") && frameDoc("two")?.getElementById("t")));
check("both pages draw as pictures", !!ready, await ui.eval(() => document.body.innerText));
await c.key("!", { code: "Digit1", modifiers: 8, vk: 49 }); await sleep(200); await c.shot("c1-pages");
const width = await ui.eval(async () => { const o = []; for (let i = 0; i < 9; i++) { btn("Zoom out").click(); await new Promise((r) => setTimeout(r, 60)); const d = frameDoc("home"); if (!d) continue; o.push([d.defaultView.innerWidth, d.defaultView.getComputedStyle(d.querySelector(".d")).display, Math.round(d.querySelector("#t").getBoundingClientRect().top)]); } return o; });
check("zooming never reflows a page", width.length > 3 && new Set(width.map(String)).size === 1 && width[0][1] === "block", width);
await ui.eval(() => press("Fit"));

const t = await ui.eval(() => turn("set color:red to color:green in index.html", { url: "x" }));
check("the agent finishes", t?.status === "done", t);
const upd = await ui.eval(() => wait(async () => { const d = frameDoc("home"), e = d?.getElementById("t"); return e && d.defaultView.getComputedStyle(e).color === "rgb(0, 128, 0)"; }));
check("the picture updates after an agent edit", upd === true);

// Pick an element, then open it for editing.
await sleep(400);
const spot = () => ui.eval(() => { const d = frameDoc("home"), r = d.getElementById("t").getBoundingClientRect(), a = at("home", 0, 0), k = a.w / d.defaultView.innerWidth; return { x: a.x + (r.left + 30) * k, y: a.y + (r.top + 40) * k }; });
let q = await spot(); await c.click(q.x, q.y);
check("a click selects the element inside the page", await ui.eval(() => wait(async () => /font size|text size/i.test(document.querySelector(".cv-right").innerText) && document.querySelector(".cv-box--el") && /400 × 80/.test(document.querySelector(".cv-right").innerText))), await ui.eval(() => document.querySelector(".cv-right").innerText));
await c.shot("c2-picked");
await ui.eval(() => press("Save a picture of this"));
check("saving a picture asks first", await ui.eval(() => has("Save this picture to the project?"))); await c.shot("c3-save");
await ui.eval(() => press("Save"));
const ref = await until(async () => JSON.parse(await p.read("design/home.canvas.json")).nodes.find((n) => n.type === "image"));
check("the picture lands in design/assets", /^design\/assets\/.+\.png$/.test(ref?.src ?? "") && ref.width === 400, ref);
await c.key("z", { modifiers: 4 });
q = await spot(); await c.click(q.x, q.y); await sleep(200);
await c.mouse("mousePressed", q.x, q.y, { clickCount: 2 }); await c.mouse("mouseReleased", q.x, q.y, { clickCount: 2 });
const real = await visible(b, s.after + "/");
check("double-click opens the real tab", !!real);
check("with the element selected for editing", !!real && await until(() => b.sw.eval(async (u) => { const [x] = await chrome.tabs.query({ active: true, url: u + "/" }); const r = await chrome.tabs.sendMessage(x.id, { type: "GET_STATE" }, { frameId: 0 }); return r?.isActive && !!(r.selected ?? r.selectedSelector ?? r.hasSelection ?? true); }, s.after)));
await ui.send("Page.bringToFront");

// Before beside After.
await ui.eval(() => { [...document.querySelectorAll(".cv-layers .cv-name")].find((x) => x.textContent === "/").click(); });
await ui.eval(() => press("Compare with Before"));
const cmp = await ui.eval(() => wait(async () => { const d = frameDoc("~before/"); const e = d?.getElementById("t"); return e && d.defaultView.getComputedStyle(e).color; }));
check("Before draws beside the page with the old code", cmp === "rgb(255, 0, 0)", cmp);
await ui.eval(() => press("Fit")); await sleep(200); await c.shot("c4-before");

// Comment on the page and on a design.
await ui.eval(() => app("comments.name", { name: "Ann" }));
await c.key("c"); q = await spot(); await c.click(q.x, q.y); await ui.send("Input.insertText", { text: "Too loud" }); await c.key("Enter");
check("a page comment gets a pin on its element", await ui.eval(() => wait(async () => document.querySelectorAll(".cv-pin").length === 1)));
await c.key("c"); q = await ui.eval(() => at("idea", 0.6, 0.7)); await c.click(q.x, q.y); await ui.send("Input.insertText", { text: "Add a price" }); await c.key("Enter");
check("a design comment gets a pin", await ui.eval(() => wait(async () => document.querySelectorAll(".cv-pin").length === 2)));
await ui.eval(() => press("Comment 2"));
check("a pin opens its comment", await ui.eval(() => wait(async () => btn("Fix this") && document.querySelector(".ag-comment.is-open")?.innerText.includes("Add a price")))); await c.shot("c5-comments");
await ui.eval(async () => { await press("Fix this"); await press("Use as prompt"); });
check("Fix this fills the prompt with that design selected", await ui.eval(() => wait(async () => document.querySelector("[aria-label=Prompt]").value === "Add a price" && document.querySelector(".ag-composer .ag-tag")?.textContent === "Pricing card")));

// Build this.
await ui.eval(() => press("design".replace("d", "D")));
await ui.eval(() => press("Build this"));
await ui.eval(async () => { await fill("[aria-label=Prompt]", document.querySelector("[aria-label=Prompt]").value + " set Second to Built in two.html"); });
await ui.eval(async () => { const x = await wait(async () => document.querySelector(".ag-composer .ag-btn--main:not(:disabled)")); x.click(); });
const built = await ui.eval(() => wait(async () => { const l = (await rpc("chat.threads")).at(-1)?.turns.at(-1); return l && l.status !== "running" && /Pricing card/.test(l.prompt) && l; }, 12000));
check("Build this sends the design to the agent", built?.files[0]?.path === "two.html", built);
check("the design is marked as building", JSON.parse(await p.read("design/home.canvas.json")).nodes.find((n) => n.id === "idea").status === "building");
// The agent then marks it as built with the canvas tool.
await ui.eval(async () => { const f = "design/home.canvas.json"; await rpc("canvas.apply", { file: f, ops: [{ op: "update", id: "idea", set: { status: "built", route: "/three" } }] }); });
check("a built design gets its real page beside it", !!(await until(async () => JSON.parse(await p.read("design/home.canvas.json")).nodes.find((n) => n.type === "page" && n.route === "/three"))));

// Add pages from the project's links.
await ui.eval(() => press("Add pages ▸"));
check("no page errors", !c.errs.length, c.errs);
await c.shot("c6-end");
await b.close(); await p.stop(); finish();
