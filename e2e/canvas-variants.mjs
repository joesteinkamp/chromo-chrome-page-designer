// Variants from the canvas. Usage: canvas-variants.mjs [servers|one-at-a-time]
import { browser, canvas, check, deadline, finish, project, session, sleep, until } from "./util.mjs";
deadline(75_000);
const one = process.argv[2] === "one-at-a-time";
const doc = JSON.stringify({ version: 1, name: "Home", nodes: [{ id: "home", type: "page", route: "/", x: 0, y: 0 }] });
const [p, b] = await Promise.all([project({ "design/home.canvas.json": doc }), browser()]);
const c = await canvas(b), { ui } = c; const s = await session(ui, p.code);
await ui.eval(() => wait(async () => frameDoc("home")?.getElementById("t")));
await ui.eval(() => [...document.querySelectorAll(".cv-layers .cv-name")][0].click());
await ui.eval(() => press("Agent"));
await ui.eval(async (one) => {
  const sel = await wait(async () => document.querySelector("select[aria-label=Variants]")); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(sel, "3"); sel.dispatchEvent(new Event("change", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60)); if (one) [...document.querySelectorAll(".ag-composer .ag-check input")][0].click();
  await fill("[aria-label=Prompt]", "set Hello to Take$N in index.html"); (await wait(async () => document.querySelector(".ag-composer .ag-btn--main:not(:disabled)"))).click();
}, one);
const shown = await ui.eval(() => wait(async () => { const t = [...document.querySelectorAll('[data-node^="~"] iframe:last-of-type')].map((f) => f.contentDocument?.getElementById("t")?.textContent); return t.length === 3 && t.every((x) => /^Take\d$/.test(x)) && t; }, 40000));
check("three variants draw side by side", shown && new Set(shown).size === 3, shown || await ui.eval(async () => [document.querySelector(".cv-right").innerText, await rpc("variants.list")]));
await ui.eval(() => press("Fit")); await sleep(300); await c.shot(`v-${one ? "one" : "servers"}`);
// Double-click opens the variant for real.
const v2 = await ui.eval(() => { const e = [...document.querySelectorAll('[data-screen^="variant:"]')][1]; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
await c.click(v2.x, v2.y); await c.mouse("mousePressed", v2.x, v2.y, { clickCount: 2 }); await c.mouse("mouseReleased", v2.x, v2.y, { clickCount: 2 });
const real = await until(async () => { const [t] = await b.sw.eval(async () => { const l = await chrome.tabs.query({ active: true, url: "http://localhost/*" }); const o = []; for (const t of l) o.push((await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => document.getElementById("t")?.textContent }))[0].result); return o; }); return t === "Take2" && t; }, 15000);
check("double-clicking a variant opens it in a real tab", real === "Take2", await b.sw.eval(async () => (await chrome.tabs.query({})).map((t) => [t.active, t.url])) + (await ui.eval(() => document.body.innerText.slice(0, 200))) + c.errs.join("\n").slice(0, 700));
await ui.send("Page.bringToFront"); await ui.eval(async (one) => { if (one) { btn("Put back")?.click(); await wait(async () => !btn("Put back")); } }, one); await sleep(300);
check("the page itself is unchanged", (await (await fetch(s.after + "/")).text()).includes("Hello"));
await ui.eval(async () => { const l = [...document.querySelectorAll(".ag-agent")][1]; btn("Use this", l).click(); });
check("Use this puts the chosen variant in the working copy", !!(await until(async () => (await (await fetch(s.after + "/")).text()).includes("Take2"), 12000)), await (await fetch(s.after + "/")).text());
check("the page picture updates", await ui.eval(() => wait(async () => frameDoc("home")?.getElementById("t")?.textContent === "Take2")));
check("the checkout is untouched until Keep", (await p.read("index.html")).includes("Hello"));
check("no page errors", !c.errs.length, c.errs);
await b.close(); await p.stop(); finish();
