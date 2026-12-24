import type { Screens, Story } from "../frame";
import type { Mock } from "../chrome-mock";
import { click, find, get } from "../play";
import { alone, changes, connected, element, reactInfo } from "../fixtures/data";
import { MIXED_VALUE } from "../../src/shared/constants";
import type { Change, ElementData } from "../../src/shared/types";

const App = async () => { const { App } = await import("../../src/panel/App"); await import("../../src/panel/panel.css"); return <App />; };

/** Plays the part of the page: keeps the element and applies the panel's edits to it. */
function page(m: Mock, data: ElementData | null, list: Change[] = [], extra: { count?: number; canRedo?: boolean } = {}): void {
  let d = data, l = list;
  const show = () => d && void m.tell(extra.count ? { type: "MULTI_ELEMENT_SELECTED", count: extra.count, data: structuredClone(d) } : { type: "ELEMENT_SELECTED", data: structuredClone(d) });
  const list_ = () => void m.tell({ type: "CHANGES_RESPONSE", changes: l, canRedo: extra.canRedo ?? false });
  const apply = (p: string, v: string) => { if (d) { d.computedStyles[p] = v; d.authoredStyles[p] = v; } };
  Object.assign(m.messages, {
    ACTIVATE: () => { setTimeout(show); },
    GET_CHANGES: () => { setTimeout(list_); },
    APPLY_STYLE: (x: any) => { apply(x.property, x.value); show(); },
    APPLY_STYLES: (x: any) => { x.changes.forEach((c: any) => apply(c.property, c.value)); show(); },
    REMOVE_AUTO_LAYOUT: () => { apply("display", "block"); show(); },
    APPLY_PROP: (x: any) => { const p = d?.componentInfo?.props?.find((q) => q.name === x.propName); if (p) p.value = x.propValue; show(); },
    UNDO_CHANGE: (x: any) => { l = l.filter((c) => c.id !== x.changeId); list_(); },
    UNDO_ALL: () => { l = []; list_(); }, CLEAR_CHANGES: () => { l = []; list_(); },
    VIEWPORT_RESIZE: (x: any) => ({ viewportWidth: x.width && Math.max(x.width, 500) }),
    LOAD_EDITS: () => ({ changes: null }),
  });
}
const story = (mock: (m: Mock) => void, play?: Story["play"]): Story => ({ mock: (m) => { connected(m); mock(m); }, render: App, play });
const selected = (d: ElementData, play?: Story["play"]) => story((m) => page(m, d), async (m) => { await get(".pd-element-info"); await play?.(m); });
const toChanges = async () => { await get(".pd-panel__mode"); (await find("the Changes tab", () => [...document.querySelectorAll<HTMLElement>("[role=radio], .pd-panel__mode button")].find((b) => b.innerText.startsWith("Changes")))).click(); };

export default {
  edit: {
    empty: story((m) => page(m, null)),
    blocked: story((m) => page(m, null), async (m) => { await get(".pd-panel__empty"); await m.tell({ type: "INJECTION_FAILED" }); }),
    saved: story((m) => { page(m, null); m.messages.LOAD_EDITS = () => ({ changes: changes.slice(0, 3) }); }),
    heading: selected(element("heading")),
    layout: selected(element("hero")),
    button: selected(element("button", { componentInfo: reactInfo, tailwindClasses: ["rounded-full", "bg-emerald-800", "px-5", "py-3"], tailwindDetected: true })),
    image: selected(element("image")),
    absolute: selected(element("sticker")),
    matching: selected(element("card"), async () => { const t = document.querySelector<HTMLElement>(".pd-element-info [aria-pressed=false], .pd-element-info input[type=checkbox]"); t?.click(); }),
    multi: story((m) => { const d = element("card"); for (const p of ["width", "height", "padding-top", "color", "background-color", "font-size"]) d.computedStyles[p] = MIXED_VALUE; page(m, d, [], { count: 3 }); }),
    deselected: story((m) => page(m, null, changes.slice(0, 3))),
  },
  changes: {
    all: story((m) => page(m, element("heading"), changes), toChanges),
    none: story((m) => page(m, element("heading")), toChanges),
    sent: story((m) => page(m, element("heading"), changes.slice(0, 4)), async () => {
      await toChanges();
      navigator.clipboard.writeText = async () => {};
      await click("Send Changes"); await click("Copy Change Instructions");
      await find("the sent changes", () => !document.querySelector<HTMLButtonElement>(".pd-panel__mode")?.innerText.includes("("));
    }),
    menu: story((m) => page(m, element("heading"), changes.slice(0, 3)), async () => { await get(".pd-element-info"); await click("Send Changes"); }),
  },
  toolbar: {
    viewport: story((m) => page(m, element("heading")), async () => { await get(".pd-element-info"); await click("Viewport sizes"); await click("Mobile"); }),
    off: story((m) => page(m, null), async () => { await get(".pd-panel__empty"); (await get("input[role=switch], button[role=switch]")).click(); }),
    layers: story((m) => page(m, element("heading"), changes.slice(0, 2), { canRedo: true }), async () => { await get(".pd-element-info"); await click("Layers pane"); }),
    canvas: { mock: (m) => { alone(m); m.tab = { id: 1, url: "chrome-extension://abcdefghijklmnopabcdefghijklmnop/canvas.html", status: "complete" }; page(m, null); }, render: App, play: async () => { await click("Agent"); } },
  },
  sync: Object.fromEntries((["connected", "connecting", "disconnected"] as const).map((status) => [status, story((m) => { page(m, null); m.messages.GET_AGENT_SYNC_STATUS = () => { setTimeout(() => m.tell({ type: "AGENT_SYNC_STATUS", enabled: true, status, endpoint: "https://sync.example.com/agent", userId: "sam-1" })); }; })])),
  crash: {
    crash: { render: async () => { const { ErrorBoundary } = await import("../../src/panel/ErrorBoundary"); await import("../../src/panel/panel.css"); const Broken = () => { const e = new Error("Cannot read properties of undefined (reading 'rect')"); e.stack = "TypeError: Cannot read properties of undefined (reading 'rect')\n    at DesignTab (panel.js:1204:18)\n    at App (panel.js:88:5)"; throw e; }; return <ErrorBoundary><Broken /></ErrorBoundary>; } },
  },
} satisfies Screens;

