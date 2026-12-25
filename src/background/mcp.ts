/**
 * Answers coding agents that were started outside Page Designer.
 *
 * They reach us through the installed helper on this computer, never over the
 * network, and only while the side panel or the canvas is open.
 */
import { exportAsSummary } from "../shared/export";
import type { Change, ElementData } from "../shared/types";
import { callCompanion, companionStatus, HOST, onHelperReady } from "./companion-client";
import { applyDraft, framesOf, tell } from "./drafts";
import { activeTab } from "./session";

const DONE = "mcpResolved";
const selected = new Map<number, ElementData>();
chrome.runtime.onMessage.addListener((m, sender) => {
  if (sender.id !== chrome.runtime.id || !sender.tab?.id) return;
  if (m?.type === "ELEMENT_SELECTED" || m?.type === "MULTI_ELEMENT_SELECTED") selected.set(sender.tab.id, m.data);
  else if (m?.type === "ELEMENT_DESELECTED") selected.delete(sender.tab.id);
});
chrome.tabs.onUpdated.addListener((id, info) => { if (info.status === "loading") selected.delete(id); });
chrome.tabs.onRemoved.addListener((id) => { selected.delete(id); });

const COMMON = ["display", "position", "width", "height", "margin", "padding", "gap", "flex-direction", "align-items", "justify-content", "grid-template-columns", "color", "background-color", "background-image", "border", "border-radius", "box-shadow", "opacity", "font-family", "font-size", "font-weight", "line-height", "letter-spacing", "text-align", "overflow", "z-index", "transform", "filter"];

async function page(): Promise<{ id: number; url: string; title: string }> {
  const t = await activeTab();
  if (!t?.id || !/^https?:|^file:/.test(t.url ?? "")) throw new Error("No web page is open in Page Designer.");
  return { id: t.id, url: t.url!, title: t.title ?? "" };
}
async function changesOn(tabId: number): Promise<Change[]> {
  const all = await Promise.all((await framesOf(tabId)).map((f) => tell(tabId, { type: "GET_CHANGES" }, f)));
  return all.flatMap((r) => (r?.changes ?? []) as Change[]);
}
const done = async (): Promise<string[]> => (await chrome.storage.session.get(DONE))[DONE] ?? [];
const json = (v: unknown) => JSON.stringify(v, null, 2);
const NO_CHANGES = "The user has not made any edits on this page.";

async function run(tool: string, a: any): Promise<string> {
  if (tool.startsWith("canvas_")) {
    if (companionStatus().state !== "connected") throw new Error("No project is open. Ask the user to open it in the Agent tab of Page Designer.");
    return (await callCompanion("canvas.tool", { name: tool, args: a })).text;
  }
  const t = await page();
  switch (tool) {
    case "get_page_info": return json({ url: t.url, title: t.title });
    case "get_selected_element": { const el = selected.get(t.id); return el ? json(el) : "Nothing is selected. Ask the user to select an element on the page."; }
    case "get_changes": { const [l, d] = await Promise.all([changesOn(t.id), done()]); return l.length ? json(l.map((c) => ({ ...c, resolved: d.includes(c.id) }))) : NO_CHANGES; }
    case "get_change_summary": { const d = await done(), l = (await changesOn(t.id)).filter((c) => !d.includes(c.id)); return l.length ? exportAsSummary(t.url, l) : NO_CHANGES; }
    case "resolve_change": {
      if (!(await changesOn(t.id)).some((c) => c.id === a.changeId)) throw new Error(`There is no edit with the id "${a.changeId}".`);
      await chrome.storage.session.set({ [DONE]: [...new Set([...(await done()), String(a.changeId)])].slice(-500) });
      return "Marked as done.";
    }
    case "get_element_styles": {
      const names = Array.isArray(a.properties) && a.properties.length ? a.properties.map(String) : COMMON;
      // Read without selecting, so the user keeps their place.
      const read = (sel: string, props: string[]) => { let el: Element | null; try { el = document.querySelector(sel); } catch { return "bad"; } if (!el) return null; const s = getComputedStyle(el); return Object.fromEntries(props.map((p) => [p, s.getPropertyValue(p)])); };
      const found = (await chrome.scripting.executeScript({ target: { tabId: t.id, allFrames: true }, func: read, args: [String(a.selector), names] })).map((r) => r.result).find((r) => r);
      if (found === "bad") throw new Error(`"${a.selector}" is not a valid selector.`);
      if (!found) throw new Error(`Nothing on the page matches "${a.selector}".`);
      return json(found);
    }
    case "apply_style": case "apply_text":
      if (typeof a.selector !== "string" || !a.selector) throw new Error("A selector is needed.");
      if (!(await applyDraft(t.id, { ...a, type: tool }))) throw new Error(`Nothing on the page matches "${a.selector}", or editing is off. The user can turn it on at the top of the side panel.`);
      return "Shown on the page as a draft. The code has not changed.";
    default: throw new Error(`Unknown tool "${tool}".`);
  }
}

// --- The line to the helper ---

let line: chrome.runtime.Port | null = null;
const views = new Set<chrome.runtime.Port>();

function link(): void {
  if (line || !views.size) return;
  const p = chrome.runtime.connectNative(HOST);
  line = p;
  // Not set up yet, or an older helper. Tried again when setup finishes.
  p.onDisconnect.addListener(() => { void chrome.runtime.lastError; if (line === p) line = null; });
  p.onMessage.addListener((m: any) => {
    if (m.ok === false) { p.disconnect(); if (line === p) line = null; return; }
    if (!m.ask) return;
    const { id, tool, args } = m.ask;
    run(tool, args ?? {}).then((result) => ({ id, result }), (e) => ({ id, error: e?.message ?? String(e) })).then((answer) => { try { p.postMessage({ answer }); } catch { /* closed meanwhile */ } });
  });
  p.postMessage({ cmd: "mcp" });
}
chrome.runtime.onConnect.addListener((v) => {
  if ((v.name !== "side-panel" && v.name !== "canvas") || !v.sender?.url?.startsWith(chrome.runtime.getURL(""))) return;
  views.add(v);
  link();
  v.onDisconnect.addListener(() => { views.delete(v); if (!views.size) { line?.disconnect(); line = null; } });
});
onHelperReady(link);
