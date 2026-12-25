/** Page side of the canvas, Before view and review comments. Top frame only. */
import type { PageContext } from "../../companion/src/protocol";
import { locate } from "../shared/fingerprint";
import type { PagePick, Picked } from "../shared/app";
import { exportAsSummary } from "../shared/export";
import { generateSelector } from "../shared/selector";
import { resolveSource } from "./source";
import { clearChanges, getChanges, undoAll } from "./change-tracker";
import { extractElementData, collectPageTokens } from "./style-bridge";
import { elementById, session, finishAnimations, mutationCount, serializePage, settle } from "./serializer";
import { holdBefore, setBeforeInfo } from "./before";
import { pinsCommand } from "./review-pins";

export interface Hooks { select(el: Element): void }

const STYLE_KEYS = ["display", "position", "width", "height", "padding", "margin", "gap", "flex-direction", "justify-content", "align-items", "color", "background-color", "background-image", "border", "border-radius", "box-shadow", "font-family", "font-size", "font-weight", "line-height", "letter-spacing", "text-align", "opacity"];

export async function contextFor(el: Element): Promise<Picked> {
  const data = extractElementData(el);
  const more = await Promise.race([resolveSource(el, data.componentInfo), new Promise<null>((r) => setTimeout(() => r(null), 2500))]);
  if (more) data.componentInfo = { ...data.componentInfo!, ...more };
  const c = data.componentInfo;
  const cs = getComputedStyle(el);
  const drafts = getChanges();
  const context: PageContext = {
    url: location.origin + location.pathname,
    selector: data.selector,
    component: c?.componentName ?? undefined,
    hierarchy: c?.componentHierarchy?.length ? c.componentHierarchy : undefined,
    source: c?.sourceFile ? `${c.sourceFile}${c.sourceLine ? `:${c.sourceLine}` : ""}` : undefined,
    callSite: c?.callSiteFile ? `${c.callSiteFile}${c.callSiteLine ? `:${c.callSiteLine}` : ""}` : undefined,
    sourceFrame: c?.sourceFrame,
    callSiteFrame: c?.callSiteFrame,
    html: data.outerHTML,
    styles: Object.fromEntries(STYLE_KEYS.map((k) => [k, cs.getPropertyValue(k)])),
    changes: drafts.length ? exportAsSummary(location.origin + location.pathname, drafts) : undefined,
  };
  return { data, context };
}

function find(m: PagePick): Element | null {
  // Ids restart when a page reloads. An old id would name some other element.
  const el = m.pdId !== undefined && (!m.session || m.session === session) ? elementById(m.pdId) : null;
  if (el) return el;
  if (m.fingerprint) return locate(document, m);
  try { return m.selector ? document.querySelector(m.selector) : null; } catch { return null; }
}

function health(): string | null {
  const nav = performance.getEntriesByType("navigation")[0] as any;
  if (nav?.responseStatus >= 400) return `The page returned an error (${nav.responseStatus}).`;
  const vite = document.querySelector("vite-error-overlay");
  if (vite) return `The site has a build error: ${(vite.shadowRoot?.querySelector(".message")?.textContent ?? "").trim().slice(0, 300) || "see your terminal"}`;
  return null;
}

/** Edits that only touched inline styles can be removed. Others need a reload. */
function clearDrafts(): { reload: boolean } {
  const reload = getChanges().some((c) => !["style", "resize", "token", "comment", "hide"].includes(c.type));
  if (!reload) undoAll();
  clearChanges();
  return { reload };
}

export function initV2(hooks: Hooks): void {
  if (window !== window.top) return;
  const run = async (m: any): Promise<unknown> => {
    switch (m.cmd) {
      case "awake": stayAwake(); return {};
      case "health": return health();
      case "settle": if (m.first) settle(); else finishAnimations(); return mutationCount();
      case "capture": return serializePage();
      case "mutations": return mutationCount();
      case "drafts": return getChanges().length;
      case "clear-drafts": return clearDrafts();
      case "tokens": return collectPageTokens();
      case "pick": { const el = find(m); return el ? contextFor(el) : null; }
      case "select": { const el = find(m); if (el) { el.scrollIntoView({ block: "center" }); hooks.select(el); } return { found: !!el, selector: el && generateSelector(el) }; }
      case "before-state": setBeforeInfo(m.info); return {};
      case "before-hold": await holdBefore(m.on); return {};
      default: return pinsCommand(m);
    }
  };
  chrome.runtime.onMessage.addListener((m: any, _s, reply) => {
    if (m?.type !== "PD2") return;
    run(m).then((data) => reply({ data }), (e) => reply({ error: e?.message ?? String(e) }));
    return true;
  });
}

let awake = false;
/** A page holding a lock is not frozen by Chrome while its tab group is collapsed. */
function stayAwake(): void {
  if (awake || !navigator.locks) return;
  awake = true;
  navigator.locks.request(`__pd-awake-${crypto.randomUUID()}`, () => new Promise<void>(() => {})).catch(() => { awake = false; });
}
