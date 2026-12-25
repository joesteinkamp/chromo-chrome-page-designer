/**
 * What the worker does while an agent session is open: keeps the Before view
 * current, captures variants, and clears drafts once they are real code.
 */
import type { ProjectInfo, SendParams } from "../../companion/src/protocol";
import type { BeforeInfo } from "../shared/app";
import { getSnapshot, type PageSnapshot } from "../shared/snapshot";
import { originOf, sameSite } from "../shared/urls";
import { emit, handle } from "./bus";
import { callCompanion, onCompanion, onCompanionOpen } from "./companion-client";
import { ensureContentScript } from "./inject";
import { routing, routingReady } from "./routing-state";
import { askTab, capture, closeManaged, isManaged, pageKey, sleep } from "./tab-pool";

const KEY = "pdSession";
let project: ProjectInfo | null = null;
/** In-place mode has no second server, so Before is whatever was captured before the first edit. */
let edited = false;
/** Pages whose Before is captured and current, by Before address */
const current = new Map<string, string>();
const making = new Map<string, Promise<void>>();
const errors = new Map<string, string>();
/** thread id → tab whose drafts were sent with it */
const sentDrafts = new Map<string, number>();

const restored = chrome.storage.session.get(KEY).then((r) => {
  const s = r[KEY];
  if (!s) return;
  edited = s.edited;
  for (const [k, v] of s.current) if (!current.has(k)) current.set(k, v);
});
const persist = () => chrome.storage.session.set({ [KEY]: { edited, current: [...current] } }).catch(() => {});

export const currentProject = () => project;
let keptHook: (files: string[]) => void | Promise<void> = () => {};
export const onKept = (fn: typeof keptHook) => { keptHook = fn; };
const serverOf = (id: string) => originOf(project?.workspaces.find((w) => w.id === id)?.server.url ?? "");

/** The address Before is read from, or null when this tab is not the working copy. */
function beforeUrl(tabUrl: string): string | null {
  if (!project || project.mode === "none") return null;
  const now = serverOf(project.active), old = serverOf("checkout");
  if (!old || !sameSite(tabUrl, now)) return null;
  const u = new URL(tabUrl);
  return pageKey(old + u.pathname + u.search);
}

function warm(url: string): Promise<void> {
  if (current.has(url)) return Promise.resolve();
  if (project?.mode === "inplace" && edited) return Promise.resolve();
  let p = making.get(url);
  if (!p) {
    errors.delete(url);
    p = capture({ url, fresh: true, reload: true }, `before:${url}`)
      .then((c) => { if ("key" in c) { current.set(url, c.key); persist(); } }, (e) => { errors.set(url, e.message); })
      .finally(() => { making.delete(url); void announce(); });
    making.set(url, p);
  }
  return p;
}

function infoFor(tabUrl: string): BeforeInfo {
  const url = beforeUrl(tabUrl);
  if (!url) return { status: "off" };
  if (current.has(url)) return { status: "ready", url };
  if (making.has(url)) return { status: "updating", url };
  return { status: "missing", url, error: errors.get(url) ?? "This page was not opened before the first change, so there is no Before." };
}

export async function activeTab(): Promise<chrome.tabs.Tab | null> {
  await routingReady;
  const known = routing.activeTabId ? await chrome.tabs.get(routing.activeTabId).catch(() => null) : null;
  return known ?? (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0] ?? null;
}
handle("tab.working", async () => { const t = await activeTab(); return t?.id && t.url ? { id: t.id, url: t.url } : null; });

/** Tell the panel and the working tab where Before stands. */
async function announce(): Promise<void> {
  const t = await activeTab();
  if (!t?.id || !t.url) return;
  const info = infoFor(t.url);
  emit({ event: "before", data: info });
  if (info.status !== "off") askTab(t.id, "before-state", { info }, 2000).catch(() => {});
}

async function follow(tabId: number, url: string): Promise<void> {
  await restored;
  const b = beforeUrl(url);
  if (!b || isManaged(tabId)) { void announce(); return; }
  if (await ensureContentScript(tabId)) askTab(tabId, "before-state", { info: infoFor(url) }, 2000).catch(() => {});
  void warm(b);
  void announce();
}
chrome.tabs.onUpdated.addListener((id, info, tab) => { if ((info.status === "complete" || info.url) && tab.active && tab.url) void follow(id, tab.url); });
chrome.tabs.onActivated.addListener(async ({ tabId }) => { const t = await chrome.tabs.get(tabId).catch(() => null); if (t?.url) void follow(tabId, t.url); });

// --- Hold to compare ---

const showing = new Map<number, { x: number; y: number; url: string }>();
handle("before.show", async (p, sender): Promise<BeforeInfo> => {
  await restored;
  const tab = sender.tab?.id ? sender.tab : await activeTab();
  if (!tab?.id || !tab.url) return { status: "off" };
  const fromPanel = !sender.tab;
  if (!p.on) { showing.delete(tab.id); if (fromPanel) askTab(tab.id, "before-hold", { on: false }, 2000).catch(() => {}); return infoFor(tab.url); }
  const info = infoFor(tab.url);
  if (info.status === "missing" && info.url && !(project?.mode === "inplace" && edited)) void warm(info.url);
  if (fromPanel) { askTab(tab.id, "before-hold", { on: true }, 2000).catch(() => {}); return info; }
  const at = p as { x?: number; y?: number };
  if (info.status === "ready") showing.set(tab.id, { x: at.x ?? 0, y: at.y ?? 0, url: info.url! });
  return info;
}, { fromPages: true });

// Any site can frame before.html, so it is only given content for a tab whose
// own content script is showing Before right now.
handle("before.frame", async (_p, sender) => {
  const s = sender.tab?.id ? showing.get(sender.tab.id) : undefined;
  const key = s && current.get(s.url);
  const snap: PageSnapshot | null = key ? await getSnapshot(key) : null;
  return snap ? { html: snap.html, x: s!.x, y: s!.y } : null;
});
handle("before.info", async (): Promise<BeforeInfo> => { await restored; const t = await activeTab(); return t?.url ? infoFor(t.url) : { status: "off" }; });
handle("before.open", async () => {
  const t = await activeTab();
  const url = t?.url && beforeUrl(t.url);
  if (!url) throw new Error("There is no Before for this page.");
  if (project?.mode === "inplace") throw new Error("In-place mode has one copy of the site, so Before is only a picture.");
  await chrome.tabs.create({ url, index: t!.index + 1 });
  return {};
});

// --- Companion ---

async function setProject(p: ProjectInfo) {
  const was = project;
  project = p;
  await restored;
  if (p.mode === "none" && (current.size || edited)) { current.clear(); errors.clear(); edited = false; persist(); }
  if (p.mode !== "none" && was?.mode !== p.mode) { const t = await activeTab(); if (t?.id && t.url) void follow(t.id, t.url); }
  void announce();
}
onCompanionOpen(() => { void callCompanion("project.info", {}).then(setProject, () => {}); });

handle("companion.rpc", async ({ method, params }) => {
  if (method === "chat.send" || method === "variants.create") await beforeEdit();
  const out: any = await callCompanion(method, params as any);
  if (method === "chat.send" && (params as SendParams).context?.changes) {
    const t = await activeTab();
    if (t?.id) sentDrafts.set(out.thread, t.id);
  }
  if (method === "workspace.keep" && out.ok) void keptHook(out.files);
  if (method === "workspace.start" || method === "workspace.discard") await setProject(out);
  return out;
});

/** In place, the agent is about to overwrite the only copy. Capture it first. */
async function beforeEdit(): Promise<void> {
  await restored;
  if (project?.mode !== "inplace" || edited) return;
  const t = await activeTab();
  const url = t?.url && beforeUrl(t.url);
  if (url) await Promise.race([warm(url), sleep(15_000)]);
  edited = true;
  persist();
}

onCompanion((e) => {
  switch (e.event) {
    case "project": void setProject(e.data); break;
    case "checkout-changed":
      if (project?.mode !== "worktree") break;
      current.clear(); persist();
      void activeTab().then((t) => { if (t?.id && t.url) return follow(t.id, t.url); });
      break;
    case "thread": {
      const turn = e.data.turns[e.data.turns.length - 1];
      const tab = sentDrafts.get(e.data.id);
      if (tab === undefined || !turn || turn.status === "running") break;
      sentDrafts.delete(e.data.id);
      if (turn.status === "done" && turn.files.length) void clearDrafts(tab);
      break;
    }
    case "code-changed":
      if (e.data.needsReload && e.data.url) void reloadWorking(e.data.url);
      break;
    case "variant-capture": void captureVariant(e.data); break;
  }
});

/**
 * Waits for hot reload to change the page and then go quiet. Gives up on a page
 * that does not change (it may have updated already) and never waits long.
 */
async function waitForHmrSettle(tabId: number): Promise<void> {
  const read = () => askTab<number>(tabId, "mutations", {}, 500).catch(() => null);
  const start = Date.now();
  let last = await read(), changed = false, same = 0;
  while (Date.now() - start < 2500) {
    await sleep(110);
    const n = await read();
    // No answer (the page may be reloading) is not quiet.
    if (n === null) same = 0;
    else if (n !== last) { changed ||= last !== null; last = n; same = 0; }
    else if (changed && ++same >= 2) return;
    if (!changed && Date.now() - start >= 700) return;
  }
}

/** The code now has these edits, so remove the overrides that previewed them. */
async function clearDrafts(tabId: number): Promise<void> {
  await waitForHmrSettle(tabId); // let hot reload land first, so the page does not flash back
  const r = await askTab<{ reload: boolean }>(tabId, "clear-drafts").catch(() => null);
  if (r?.reload) await chrome.tabs.reload(tabId).catch(() => {});
}
async function reloadWorking(url: string): Promise<void> {
  const t = await activeTab();
  if (t?.id && t.url && sameSite(t.url, url) && !isManaged(t.id)) await chrome.tabs.reload(t.id).catch(() => {});
}

async function captureVariant({ set, variant, url }: { set: string; variant: string; url: string }): Promise<void> {
  const key = `variant:${set}/${variant}`;
  try {
    await capture({ url, fresh: true, reload: true }, key);
    emit({ event: "captured", data: { url: key, key } });
  } catch (e) { emit({ event: "capture-failed", data: { url: key, error: (e as Error).message } }); }
  await closeManaged((u) => sameSite(u, url) && !sameSite(u, serverOf(project?.active ?? "")) && !sameSite(u, serverOf("checkout")));
  await callCompanion("variants.captured", { set, variant }).catch(() => {});
}
