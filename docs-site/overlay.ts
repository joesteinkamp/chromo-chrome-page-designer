/** Runs the extension's real content script on the sample page: ?story=<story> */
import { comments, connected } from "./fixtures/data";
import { installChrome, type Mock } from "./chrome-mock";
import { at, drag, find, get, mouse, pause, stayInFrame, type Point } from "./play";
import "../src/content/overlay-tokens.css";
import "../src/content/content.css";

const sample = "sample/index.html";
const q = (css: string, n = 0) => get(css, n);
const m: Mock = installChrome();
/** A message that gets no reply. */
const order = async (message: object) => { void m.tell(message); await pause(80); };
const pick = async (css: string) => { const x = await q(css); await m.tell({ type: "SELECT_ELEMENT", selector: css }); await pause(60); return x; };
const hover = (p: Point, init: MouseEventInit = {}) => mouse("mousemove", p, init);
const pins = () => m.tell({ type: "PD2", cmd: "pins", pins: comments.filter((c) => !c.anchor.canvas).map((c, i) => ({ id: c.id, number: i + 1, anchor: c.anchor, resolved: c.resolved })) });
const before = async (state: object) => { m.app["before.show"] = state as never; await m.tell({ type: "PD2", cmd: "before-state", info: state }); await m.tell({ type: "PD2", cmd: "before-hold", on: true }); };
const comment = async (text: string) => { await click(".__pd-comment-btn"); const t = await q(".__pd-comment-popover textarea") as HTMLTextAreaElement; t.value = text; t.dispatchEvent(new Event("input", { bubbles: true })); };
/** The picker looks at what is under the pointer, so a click needs a position. */
const click = async (css: string) => { mouse("click", at(await q(css))); await pause(60); };
const save = async () => { const b = await find("Save", () => [...document.querySelectorAll<HTMLElement>(".__pd-comment-popover button")].find((x) => /save|add/i.test(x.textContent ?? ""))); b.click(); await pause(60); };

// Stories have to reach into the comment layer, which is closed to pages.
const attach = Element.prototype.attachShadow;
Element.prototype.attachShadow = function (o) { return attach.call(this, { ...o, mode: "open" }); };

export const STORIES: Record<string, () => Promise<unknown>> = {
  ready: async () => {},
  hover: async () => hover(at(await q(".hero"), 0.5, 0.05)),
  selected: () => pick(".hero"),
  text: () => pick("h1"),
  spacing: () => pick(".card"),
  measure: async () => { await pick(".card"); hover(at(await q(".card", 2), 0.5, 0.95), { altKey: true, metaKey: true }); },
  image: () => pick(".hero-art"),
  position: () => pick(".sticker"),
  "editing-text": async () => { const h = await pick("h1"); mouse("dblclick", at(h, 0.2)); },
  matching: async () => { await pick(".card"); await order({ type: "TOGGLE_MULTI_EDIT", enabled: true }); },
  multi: async () => { await pick(".card"); mouse("click", at(await q(".card", 1), 0.5, 0.95), { shiftKey: true, metaKey: true }); },
  marquee: async () => { const p = at(await q(".stage-note"), 0.98, 0.98); await drag({ x: p.x, y: p.y + 20 }, at(await q(".card", 1), 0.3, 0.3), { hold: true, kind: "mouse" }); },
  resizing: async () => { await pick(".hero-art"); const h = at(await q(".__pd-handle", 7)); await drag(h, { x: h.x - 40, y: h.y - 40 }, { hold: true, kind: "mouse" }); },
  reorder: async () => { const c = await pick(".card"); await drag(at(c, 0.5, 0.9), at(await q(".card", 2), 0.9, 0.6), { hold: true, kind: "mouse" }); },
  snapping: async () => { const s = await pick(".sticker"); const p = at(s); await drag(p, { x: p.x + 90, y: p.y + 3 }, { hold: true, kind: "mouse" }); const r = (await q(".stage-note")).getBoundingClientRect(); mouse("mousemove", { x: r.left + r.width / 2 + 2, y: r.top + r.height / 2 }); },
  menu: async () => { const c = await pick(".card"); mouse("contextmenu", at(c, 0.6, 0.4)); },
  "comment-new": async () => { await pick(".btn-primary"); await comment("Use the shared menu button here"); },
  "comment-pins": async () => { await pick(".btn-primary"); await comment("Use the shared menu button here"); await save(); await pick("h1"); await comment("Try a shorter headline"); await save(); await order({ type: "DESELECT_FRAME" }); },
  "comment-edit": async () => { await STORIES["comment-pins"](); await click(".__pd-comment-pin"); },
  layers: async () => { await order({ type: "TOGGLE_LAYERS_PANE", enabled: true }); await pick("h1"); },
  "layers-search": async () => { await order({ type: "TOGGLE_LAYERS_PANE", enabled: true }); const i = await find("the layer search", () => document.querySelector<HTMLInputElement>("[class*=__pd-layers] input, [id*=__pd-layers] input") ?? [...document.querySelectorAll("[class*='__pd-']")].map((e) => e.shadowRoot?.querySelector("input")).find(Boolean)); i.value = "card"; i.dispatchEvent(new Event("input", { bubbles: true })); await pause(200); },
  pins,
  "pin-hot": async () => { await pins(); await m.tell({ type: "PD2", cmd: "pins-reveal", thread: comments[1].id }); },
  "pin-place": async () => { await pins(); await m.tell({ type: "PD2", cmd: "pins-place" }); await pause(30); mouse("mousemove", at(await q(".card", 1))); },
  "pin-write": async () => { await m.tell({ type: "PD2", cmd: "pins-place" }); await pause(30); mouse("click", at(await q("h1"), 0.4)); },
  before: () => before({ status: "ready" }),
  "before-updating": () => before({ status: "updating" }),
  "before-missing": () => before({ status: "missing", error: "This page is new, so there is no Before." }),
};


async function run(): Promise<void> {
  const id = new URLSearchParams(location.search).get("story") ?? "ready", html = document.documentElement;
  connected(m);
  stayInFrame();
  const base = new URL(sample, location.href), page = new DOMParser().parseFromString(await (await fetch(base)).text(), "text/html");
  for (const e of page.querySelectorAll("[src]")) e.setAttribute("src", new URL(e.getAttribute("src")!, base).href);
  const css = document.createElement("link"); css.rel = "stylesheet"; css.href = new URL("site.css", base).href;
  const styled = new Promise((r) => { css.onload = css.onerror = r; });
  document.head.append(css);
  document.body.replaceChildren(...page.body.childNodes);
  await styled;
  document.addEventListener("click", (e) => { if ((e.target as Element).closest?.("a")) e.preventDefault(); });
  await import("../src/content/main");
  await m.tell({ type: "ACTIVATE" });
  try { if (!STORIES[id]) throw new Error(`No story "${id}"`); await STORIES[id](); html.dataset.story = "ready"; }
  catch (e) { console.error(e); html.dataset.story = "failed"; html.dataset.why = String((e as Error).message); }
}
void run();
