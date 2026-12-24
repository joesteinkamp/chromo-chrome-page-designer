// Drawing and editing: every change must reach the file, and agent edits must survive ours.
import { browser, canvas, check, deadline, finish, project, session, sleep, until } from "./util.mjs";
deadline(75_000);
const [p, b] = await Promise.all([project(), browser()]);
const c = await canvas(b), { ui } = c, F = "design/home.canvas.json";
await session(ui, p.code);
await ui.eval(() => wait(async () => !!document.querySelector(".cv-file")));
await ui.eval(() => [...document.querySelectorAll(".cv-zoom button")][1].click()); await sleep(100);
const nodes = async () => { try { return JSON.parse(await p.read(F)).nodes; } catch { return []; } };
const flat = (l) => l.flatMap((n) => [n, ...flat(n.children ?? [])]);
const node = async (f) => until(async () => flat(await nodes()).find(f), 4000);
await c.key("f"); await c.drag(300, 150, 700, 500);
const frame = await node((n) => n.type === "frame");
check("drawing a frame saves it to the file", frame?.width === 400 && frame.height === 350 && frame.status === "idea", frame);
await c.key("r"); await c.drag(340, 200, 440, 260);
const rect = await node((n) => n.type === "rect");
check("a rectangle drawn on a frame goes inside it", rect?.x === 40 && rect.y === 50 && rect.width === 100 && (await nodes()).length === 1, await nodes());
await c.key("t"); await c.click(340, 300); await c.ui.send("Input.insertText", { text: "Sign up" }); await c.key("Escape");
check("text is typed in place", !!(await node((n) => n.text === "Sign up")));
await c.drag(390, 230, 451, 251);
check("dragging moves by the right amount", (await node((n) => n.id === rect.id && n.x !== 40))?.x >= 96, await nodes());
await c.key("z", { modifiers: 4 });
check("undo puts it back", !!(await until(async () => flat(await nodes()).find((n) => n.id === rect.id)?.x === 40)));
await c.key("z", { modifiers: 12 });
check("redo moves it again", !!(await until(async () => flat(await nodes()).find((n) => n.id === rect.id)?.x !== 40)));

// An agent edits the same file while we do.
const text = (await node((n) => n.text === "Sign up")).id;
await ui.eval(async (F, frame, text, rect) => {
  const other = rpc("canvas.apply", { file: F, ops: [{ op: "add", parent: frame, node: { id: "agent-note", type: "text", text: "From the agent", x: 10, y: 300 } }, { op: "update", id: text, set: { style: { fontSize: "28px" } } }] });
  [...document.querySelectorAll(".cv-layers .cv-caret")][0].click(); await other;
}, F, frame.id, text, rect.id);
await c.click(451, 251); await c.key("ArrowRight"); await c.key("ArrowRight");
const all = flat(await nodes());
check("agent and hand edits both survive", all.some((n) => n.id === "agent-note") && (await until(async () => flat(await nodes()).find((n) => n.id === text).style?.fontSize === "28px")), all);

// Auto layout.
await c.key("Escape"); await ui.eval(() => press("Auto layout"));
const auto = await node((n) => n.id === frame.id && n.style?.display === "flex");
check("auto layout becomes flex", !!auto, auto); await c.shot("d1-auto");
await ui.eval(async () => { const f = [...document.querySelectorAll(".cv-field")].find((x) => x.innerText.trim() === "Gap").querySelector("input"); f.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(f, "24"); f.dispatchEvent(new Event("input", { bubbles: true })); await new Promise((r) => setTimeout(r, 40)); f.blur(); });
check("a gap typed as a number becomes pixels", !!(await node((n) => n.id === frame.id && n.style?.gap === "24px")));

// Shapes: combine, pen, copy.
await c.key("Escape"); await c.click(900, 700);
await c.key("r"); await c.drag(800, 150, 900, 250); await c.key("o"); await c.drag(850, 200, 950, 300);
await c.drag(780, 130, 960, 320); await ui.eval(() => press("Subtract"));
const combo = await node((n) => n.boolean === "subtract");
check("shapes combine and keep their parts", combo?.children.length === 2, combo); await c.shot("d2-combine");
await c.key("p"); for (const [x, y] of [[800, 400], [900, 400], [850, 480], [800, 400]]) await c.click(x, y);
const pen = await node((n) => n.type === "path"); check("the pen closes a path", /Z$/.test(pen?.d ?? "") && pen.width === 100, pen);
await c.key("d", { modifiers: 4 }); check("duplicate works", !!(await until(async () => flat(await nodes()).filter((n) => n.type === "path").length === 2)));
await c.key("Backspace"); check("delete works", !!(await until(async () => flat(await nodes()).filter((n) => n.type === "path").length === 1)));

// Reuse.
await ui.eval((id) => { [...document.querySelectorAll(".cv-layers .cv-name")].find((x) => x.textContent === "New design").click(); }, frame.id); await sleep(80);
await ui.eval(() => press("Add a linked copy"));
const inst = await node((n) => n.type === "instance"); check("a linked copy points to its source", inst?.ref === frame.id, inst);
await c.shot("d3-instance");

// Imports.
const drop = (name, type, text) => ui.eval((name, type, text) => { const d = new DataTransfer(); d.items.add(new File([text], name, { type })); const i = document.querySelector("header input[type=file]"); i.files = d.files; i.dispatchEvent(new Event("change", { bubbles: true })); }, name, type, text);
await drop("logo.svg", "image/svg+xml", '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><script>window.bad=1</script><rect width="40" height="50" fill="#f00" onclick="bad()"/><g transform="translate(50 0)"><circle cx="20" cy="25" r="20" fill="blue"/></g></svg>');
await until(async () => JSON.stringify(await nodes()).includes("rgb(255, 0, 0)"));
const js = JSON.stringify(await nodes());
check("an SVG imports as editable shapes without scripts", /"width":40,"height":50/.test(js) && !/script|onclick|bad\(/.test(js), js.slice(-700));
await drop("x.pen", "", JSON.stringify({ version: "2.28", children: [{ id: "a", type: "frame", name: "Pen frame", x: 0, y: 0, width: 200, height: 100, fill: "#00ff00", layout: "horizontal", gap: 8, children: [{ id: "b", type: "text", content: "From Pencil", fontSize: 18 }] }] }));
check("a .pen file imports", !!(await node((n) => n.text === "From Pencil")), (await nodes()).at(-1));

// The file breaks, then recovers.
const good = await p.read(F); p.write(F, "{ nope");
check("a broken file keeps the last good design", await ui.eval(() => wait(async () => /Showing the last good version/.test(document.body.innerText) && !!document.querySelector(".cv-frame")))); await c.shot("d4-broken");
p.write(F, good); check("and recovers", await ui.eval(() => wait(async () => !/last good version/.test(document.body.innerText))));
await ui.eval(() => press("Fit")); await sleep(300); await c.shot("d5-all");
check("no page errors", !c.errs.length, c.errs);
await b.close(); await p.stop(); finish();
