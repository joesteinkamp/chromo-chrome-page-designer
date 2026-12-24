import type { Screens, Story } from "../frame";
import { never, refuse, type Mock } from "../chrome-mock";
import { at, click, drag, find, get, key, mouse, pause, type } from "../play";
import { comments, connected, alone, pages, picked, project, turn, thread, variants, view, WORK } from "../fixtures/data";
import { doc, fullDoc, pagesDoc } from "../fixtures/canvas-doc";
import { applyOps, emptyCanvas, type CanvasDoc } from "../../companion/src/canvas-model";
import type { VariantSet } from "../../companion/src/protocol";

const App = async () => { const { Canvas } = await import("../../src/canvas/Canvas"); return <Canvas />; };
const store = () => import("../../src/canvas/store");
const stage = () => import("../../src/canvas/Stage");
const el = (id: string) => get(`[data-node="${id}"]`);
const label = (id: string) => get(`[data-label="${id}"]`);

/** A project whose canvas file is kept in memory. */
function open(m: Mock, start: CanvasDoc, o: { error?: string } = {}): void {
  connected(m);
  let d = structuredClone(start);
  m.rpc["canvas.get"] = ({ file }) => ({ file, doc: file.includes("home") ? d : emptyCanvas(), error: o.error });
  m.rpc["canvas.apply"] = ({ ops }) => { const r = applyOps(d, ops); d = r.doc; return r; };
  m.rpc["canvas.saveImage"] = { src: "design/assets/picture.png" };
  m.app["pages.pick"] = ({ fingerprint: f }) => structuredClone(Object.values(picked).find((p) => p.data.tag === f?.tag && (f?.classes ?? []).every((c) => p.data.classes.includes(c))) ?? picked.heading);
}
const fit = async () => { (await stage()).fit(); await pause(120); };
/** Zoom to an object, as Shift+2 does. */
async function zoomTo(...ids: string[]) { const g = await import("../../src/canvas/geometry"), s = await store(); await el(ids[0]); const b = g.union(ids.map(g.boxOf)); if (b) s.setView(g.viewFor(b, 90)); await pause(120); }
const loaded = () => find("the pages", () => { const f = [...document.querySelectorAll<HTMLIFrameElement>(".cv-screen iframe")]; return f.length > 0 && f.every((x) => x.contentDocument?.readyState === "complete" && x.contentDocument.body?.children.length); });
const story = (start: CanvasDoc, play?: Story["play"], more?: (m: Mock) => void, error?: string): Story => ({ mock: (m) => { open(m, start, { error }); more?.(m); }, render: App, play: async (m) => { await get(".cv-stage"); if (start.nodes.length) { await pause(60); await fit(); } await play?.(m); } });
/** The designs with one of them selected. */
const pickNode = (...ids: string[]) => story(doc, async () => { (await store()).select(ids); await zoomTo(...ids); });
const onPages = (play?: Story["play"], more?: (m: Mock) => void) => story(pagesDoc, async (m) => { await loaded(); await fit(); await play?.(m); }, more);
const pickHome = async () => { (await store()).select(["home"]); };
const pickHeading = async () => { const f = await get<HTMLIFrameElement>('[data-node="home"] iframe'), h = await find("the heading", () => f.contentDocument?.querySelector("h1")); await (await store()).pickElement("home", `page:${WORK}/`, `${WORK}/`, h, pages["/"].session); };
const tool = async (t: string) => { await click(t); };
const withVariants = (v: VariantSet) => (m: Mock) => { m.rpc["variants.list"] = [v]; };
/** Pictures of variants arrive as their servers come up. */
const showVariants = async (n: number) => { const s = await store(); const shots = Object.fromEntries("abc".slice(0, n).split("").map((id, i) => [`variant:v1/${id}`, { snap: { ...pages["/"], html: pages["/"].html.replace("Plants that forgive you", ["Plants that forgive you, boldly", "Twelve plants. No drama.", "Low light, high spirits"][i]) } }])); s.set({ shots: { ...s.get().shots, ...shots } }); await pause(200); await fit(); };

export default {
  "canvas-start": {
    loading: { mock: (m) => { open(m, emptyCanvas()); m.app["companion.status"] = never; }, render: App },
    empty: story(emptyCanvas()),
    "no-site": { mock: (m) => alone(m), render: App },
    browser: { mock: (m) => { alone(m); m.storage["canvas:"] = { ...doc, nodes: doc.nodes.slice(1, 3) }; }, render: App, play: async () => { await el("basket"); await fit(); } },
    problem: story(doc, undefined, undefined, "design/home.canvas.json has a mistake on line 14."),
    "view-only": { query: "site=https://fernhouse.example", mock: (m) => { alone(m); m.app["site.canvas"] = { doc: { ...fullDoc, nodes: fullDoc.nodes.slice(2, 5) }, via: "git" }; m.app["comments.view"] = view(); }, render: App, play: async () => { await el("basket"); await fit(); (await store()).select(["basket"]); } },
    deployed: { query: "site=https://fernhouse.example", mock: (m) => { alone(m); m.app["site.canvas"] = { doc: pagesDoc, via: "site" }; }, render: App, play: async () => { await el("home"); await fit(); (await store()).select(["home"]); } },
    naming: story(doc, async () => { await click("Canvas"); await click("New canvas…"); }),
    files: story(doc, async () => { await click("Canvas"); }),
  },
  "canvas-pages": {
    pages: onPages(),
    page: onPages(pickHome),
    element: onPages(async () => { await zoomTo("home"); await pickHeading(); await get(".cv-props"); }),
    "element-loading": onPages(async () => { await zoomTo("home"); void pickHeading(); await find("the message", () => document.body.innerText.includes("Reading the element")); }, (m) => { m.app["pages.pick"] = never; }),
    "element-gone": onPages(async () => { await zoomTo("home"); await pickHeading(); }, (m) => { m.app["pages.pick"] = null as never; }),
    "save-picture": onPages(async () => {
      await zoomTo("home");
      (chrome.tabs as any).captureVisibleTab = async () => { const c = document.createElement("canvas"); c.width = innerWidth * devicePixelRatio; c.height = innerHeight * devicePixelRatio; const x = c.getContext("2d")!; x.fillStyle = "#dcebd9"; x.fillRect(0, 0, c.width, c.height); x.fillStyle = "#12402a"; x.font = `700 ${40 * devicePixelRatio}px Georgia`; x.fillText("Plants that forgive you", 0, 40 * devicePixelRatio); return c.toDataURL(); };
      await pickHeading(); await click("Save a picture of this"); await get("dialog[open]");
    }),
    full: onPages(async () => { await pickHome(); await click("Show full page"); await fit(); }),
    compare: onPages(async () => { await pickHome(); await click("Compare with Before"); await pause(300); await fit(); }, (m) => { m.app["pages.capture"] = ({ url }) => { const p = /care/.test(url) ? pages["/care"] : pages["/"]; return { snapshot: { ...p, url, html: url.startsWith(WORK) ? p.html.replace("Plants that forgive you", "Plants that forgive") : p.html } }; }; }),
    loading: story(pagesDoc, pickHome, (m) => { m.app["pages.capture"] = never; }),
    failed: story(pagesDoc, async () => { await pickHome(); await get(".cv-bad"); await fit(); }, (m) => { m.app["pages.capture"] = refuse("The page returned an error (500)."); }),
    stale: onPages(async (m) => { await pickHome(); m.app["pages.capture"] = refuse("The site has a build error: Unexpected token in Home.tsx"); await click("Refresh"); await get(".cv-banner"); }),
    stopped: story(pagesDoc, pickHome, (m) => { m.rpc["project.info"] = project({ mode: "none", workspaces: [], active: "" }); }),
    add: onPages(async () => { await click("Add pages"); await get(".cv-pages"); }),
  },
  "canvas-objects": {
    all: story(fullDoc, async () => { await loaded(); await fit(); }),
    none: story(doc),
    frame: pickNode("basket"),
    "plain-frame": pickNode("phone"),
    "in-row": pickNode("title"),
    section: pickNode("ideas"),
    rect: pickNode("rect"), ellipse: pickNode("ellipse"), line: pickNode("line"), path: pickNode("path"), image: pickNode("image"), icon: pickNode("icon"),
    text: pickNode("phone-t"), note: pickNode("note"), group: pickNode("group"), shape: pickNode("bite"), mask: pickNode("masked"), reusable: pickNode("pay"), copy: pickNode("copy"), options: pickNode("options"),
    many: pickNode("basket", "phone", "visit"),
    missing: story({ ...doc, nodes: [{ id: "orphan", type: "instance", name: "Card copy", ref: "deleted", x: 0, y: 0 }, { id: "no-image", type: "image", name: "Hero photo", src: "design/assets/gone.png", x: 180, y: 0, width: 160, height: 100 }] }, async () => { (await store()).select(["orphan"]); }),
  },
  "canvas-tools": {
    layers: story(doc, async () => { for (const n of [0, 1, 2]) { const c = [...document.querySelectorAll<HTMLElement>(".cv-layers .cv-caret.is-closed")].filter((x) => x.style.visibility !== "hidden")[n]; c?.click(); await pause(30); } (await store()).select(["title"]); }),
    rename: story(doc, async () => { (await find("the layer", () => [...document.querySelectorAll<HTMLElement>(".cv-layers .cv-name")].find((x) => x.innerText === "Basket"))).dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); }),
    drawing: story(doc, async () => { await zoomTo("note", "locked"); await tool("Rectangle"); const s = await get(".cv-stage"); await drag(at(s, 0.3, 0.62), at(s, 0.6, 0.86), { hold: true }); }),
    pen: story(doc, async () => { await zoomTo("note", "locked"); await tool("Pen"); const s = await get(".cv-stage"); for (const [x, y] of [[0.3, 0.8], [0.4, 0.62], [0.55, 0.7]]) { const p = at(s, x, y); await drag(p, { x: p.x + 40, y: p.y - 20 }); } }),
    marquee: story(doc, async () => { const s = await get(".cv-stage"); await drag(at(s, 0.02, 0.06), at(s, 0.72, 0.62), { hold: true }); }),
    resizing: story(doc, async () => { (await store()).select(["locked"]); await zoomTo("note", "locked"); await pause(300); const h = at(await get(".cv-handle", 4)); await drag(h, { x: h.x + 60, y: h.y + 50 }, { hold: true }); }),
    snapping: story(doc, async () => { await zoomTo("basket", "phone", "visit"); const p = at(await label("phone"), 0.3, 0.3); await drag(p, { x: p.x + 24, y: p.y + 40 }, { hold: true }); mouse("pointermove", { x: p.x + 24, y: p.y + 3 }); await pause(60); }),
    "editing-text": story(doc, async () => { (await store()).select(["title"]); await zoomTo("basket"); await key("Enter", document.body); await get(".cv-edit"); }),
    moved: story(doc, async () => { const s = await store(); s.select(["basket"]); s.commit([{ op: "update", id: "basket", set: { y: 760 } }]); await zoomTo("basket"); }),
    zoomed: story(doc, async () => { await zoomTo("rect"); }),
    message: story(doc, async () => { const { addFiles } = await stage(); await addFiles([new File(["x"], "brief.docx", { type: "application/msword" })], 0, 0); }),
  },
  "canvas-comments": {
    pins: onPages(async () => { await click("Comments"); await get(".cv-pin"); }),
    writing: onPages(async () => { await tool("Comment"); const p = at(await el("home"), 0.3, 0.4); mouse("pointerdown", p); await get(".cv-compose"); await type("Comment", "Can this be two lines on a phone?"); }),
    "on-design": story(doc, async () => { await zoomTo("basket"); await tool("Comment"); mouse("pointerdown", at(await el("basket"), 0.8, 0.2)); await get(".cv-compose"); }),
    "no-name": onPages(async () => { await tool("Comment"); mouse("pointerdown", at(await el("home"), 0.3, 0.4)); await type("Comment", "Too tall"); await click("Comment", 1); }, (m) => { m.app["comments.view"] = view({ me: "", threads: comments.slice(0, 2) }); }),
  },
  "canvas-agent": {
    prompt: story(doc, async () => { (await store()).select(["basket"]); await zoomTo("basket"); await click("Build this"); }),
    session: onPages(async () => { await click("Agent"); await get(".ag-turn"); }, (m) => { m.rpc["chat.threads"] = [thread([turn()])]; }),
    working: onPages(async () => { await click("Agent"); await showVariants(1); }, withVariants(variants(["ready", "working", "queued"]))),
    variants: onPages(async () => { await click("Agent"); await showVariants(3); }, withVariants(variants(["ready", "ready", "ready"]))),
    failed: onPages(async () => { await click("Agent"); await showVariants(1); }, withVariants(variants(["applied", "failed"]))),
  },
} satisfies Screens;

