/**
 * Real tabs behind the canvas. They sit in one collapsed "Chromo" group, load
 * pages with the user's own sign-in, and are read into static snapshots.
 */
import type { Captured, PagePick, Picked } from "../shared/app";
import { clearSnapshots, expireSnapshots, putSnapshot, type PageSnapshot } from "../shared/snapshot";
import { sameSite } from "../shared/urls";
import { emit, handle } from "./bus";
import { ensureContentScript } from "./inject";
import { persistRouting, routing, routingReady } from "./routing-state";

const KEY = "pdPool";
const MAX_LIVE = 7;
const MAX_AT_ONCE = 3;
const LOAD_MS = 25_000;

interface Entry { tabId: number; url: string; used: number; /** Opened to edit, but still signing in */ edit?: boolean }
let pool: Entry[] = [];
let group: number | null = null;
const busy = new Map<number, number>();

const ready = chrome.storage.session.get(KEY).then(async (r) => {
  const s = r[KEY] as { pool: Entry[]; group: number | null } | undefined;
  if (!s) return;
  group = s.group;
  for (const e of s.pool) if (await chrome.tabs.get(e.tabId).catch(() => null)) pool.push(e);
});
const persist = () => chrome.storage.session.set({ [KEY]: { pool, group } }).catch(() => {});

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const pageKey = (url: string) => { const u = new URL(url); u.hash = ""; return u.href; };

/** Ask our content script in a page's top frame. */
export async function askTab<T = any>(tabId: number, cmd: string, data: object = {}, ms = 20_000): Promise<T> {
  const r = await Promise.race([
    chrome.tabs.sendMessage(tabId, { type: "PD2", cmd, ...data }, { frameId: 0 }),
    sleep(ms).then(() => { throw new Error("The page did not respond."); }),
  ]) as any;
  if (r?.error) throw new Error(r.error);
  return r?.data as T;
}

export const isManaged = (tabId: number) => pool.some((e) => e.tabId === tabId);

async function windowFor(): Promise<number | undefined> {
  const w = await chrome.windows.getLastFocused({ windowTypes: ["normal"] }).catch(() => null);
  return w?.id;
}

async function addToGroup(tabId: number): Promise<void> {
  if (group !== null && !(await chrome.tabGroups.get(group).catch(() => null))) group = null;
  try {
    group = await chrome.tabs.group(group !== null ? { tabIds: tabId, groupId: group } : { tabIds: tabId });
    await chrome.tabGroups.update(group, { title: "Chromo", color: "blue", collapsed: !opened });
  } catch { /* the user may be dragging tabs; grouping is cosmetic */ }
}

async function draftCount(tabId: number): Promise<number> {
  return askTab<number>(tabId, "drafts", {}, 1500).catch(() => 0);
}

/** Close the longest-unused tabs. Never one in use, on screen, or with edits. */
async function makeRoom(): Promise<void> {
  if (pool.length < MAX_LIVE) return;
  for (const e of [...pool].sort((a, b) => a.used - b.used)) {
    if (pool.length < MAX_LIVE) return;
    if (busy.has(e.tabId)) continue;
    const tab = await chrome.tabs.get(e.tabId).catch(() => null);
    if (tab && (tab.active || (await draftCount(e.tabId)) > 0)) continue;
    pool = pool.filter((x) => x !== e);
    if (tab) await chrome.tabs.remove(e.tabId).catch(() => {});
  }
}

export interface TabWant { url: string; fresh?: boolean; reload?: boolean }

// One at a time, or parallel captures would each see room for one more tab.
let turn: Promise<unknown> = Promise.resolve();
function acquire(want: TabWant): Promise<Entry> {
  const p = turn.then(() => find(want));
  turn = p.catch(() => {});
  return p;
}

async function find({ url, fresh, reload }: TabWant): Promise<Entry> {
  await Promise.all([ready, routingReady]);
  const key = pageKey(url);
  if (!/^https?:/.test(key)) throw new Error("Only web pages can be shown.");
  if (!fresh) {
    // A page being edited shows its drafts, so read it where it is.
    for (const tabId of routing.activatedTabs) {
      if (isManaged(tabId)) continue;
      const t = await chrome.tabs.get(tabId).catch(() => null);
      if (t?.url && pageKey(t.url) === key) { hold(tabId, 1); return { tabId, url: key, used: Date.now() }; }
    }
  }
  let e = pool.find((x) => x.url === key);
  if (e) {
    hold(e.tabId, 1);
    const tab = await chrome.tabs.get(e.tabId).catch(() => null);
    if (!tab) { release(e); pool = pool.filter((x) => x !== e); e = undefined; }
    else {
      // The user may have clicked through to another page in this tab.
      if (tab.url && new URL(tab.url).pathname !== new URL(key).pathname && !tab.active && (await draftCount(e.tabId)) === 0) await chrome.tabs.update(e.tabId, { url: key });
      else if (reload) await chrome.tabs.reload(e.tabId);
      e.used = Date.now();
    }
  }
  if (!e) {
    await makeRoom();
    // Start blank: the tab must be known before its page starts loading, or
    // the settle shim would miss the page's first scripts.
    const tab = await chrome.tabs.create({ url: "about:blank", active: false, windowId: await windowFor() });
    e = { tabId: tab.id!, url: key, used: Date.now() };
    pool.push(e);
    hold(e.tabId, 1);
    await chrome.tabs.update(e.tabId, { autoDiscardable: false }).catch(() => {});
    await addToGroup(e.tabId);
    await chrome.tabs.update(e.tabId, { url: key });
  }
  persist();
  return e;
}
const hold = (id: number, n: number) => { const v = (busy.get(id) ?? 0) + n; if (v > 0) busy.set(id, v); else busy.delete(id); };
const release = (e: Entry) => { hold(e.tabId, -1); if (!busy.size) tuck(); };

// Chrome freezes pages in a collapsed group after a couple of seconds, and a
// frozen page answers nothing. The page holds a lock that prevents this (see
// "awake" in content/v2.ts). Where locks are missing, or a reload dropped
// ours, the group stays open while one of its tabs is in use.
let opened = false;
async function wake(tabId: number, url: string): Promise<void> {
  if (!isManaged(tabId) || group === null) return;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const locks = /^https:/.test(url) || isLoopback(url);
  if (locks && !(tab as { frozen?: boolean } | null)?.frozen) return;
  opened = true;
  await chrome.tabGroups.update(group, { collapsed: false }).catch(() => {});
  for (let i = 0; i < 20 && ((await chrome.tabs.get(tabId).catch(() => null)) as { frozen?: boolean } | null)?.frozen; i++) await sleep(50);
}
const isLoopback = (url: string) => /^(localhost|.*\.localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(new URL(url).hostname);
async function tuck(): Promise<void> {
  if (!opened || group === null) return;
  const [on] = await chrome.tabs.query({ groupId: group, active: true }).catch(() => []);
  if (busy.size || on) return;
  opened = false;
  await chrome.tabGroups.update(group, { collapsed: true }).catch(() => {});
}
/** Load finished: make sure our script is there and the page stays awake. */
async function reach(e: Entry): Promise<boolean> {
  await wake(e.tabId, e.url);
  if (!(await ensureContentScript(e.tabId))) return false;
  if (isManaged(e.tabId)) await askTab(e.tabId, "awake", {}, 2000).catch(() => {});
  return true;
}

async function loaded(tabId: number): Promise<void> {
  const end = Date.now() + LOAD_MS;
  await sleep(50);
  for (;;) {
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t) throw new Error("The tab was closed.");
    if (t.status === "complete" && !t.pendingUrl) return;
    if (Date.now() > end) return; // some pages never stop loading; use what is there
    await sleep(100);
  }
}

// Hidden tabs do not run animation frames, so managed pages get a shim. Only a
// registered script is sure to run before the page's own, so it is registered
// for the site just while one of our tabs is loading. It does nothing in a
// visible tab, so a tab of the user's that loads meanwhile is unaffected.
const shims = new Map<string, number>();
let shimTurn: Promise<unknown> = Promise.resolve();
function shim(url: string, n: 1 | -1): Promise<void> {
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  const p = shimTurn.then(async () => {
    const was = shims.get(host) ?? 0, now = was + n;
    shims.set(host, now);
    const id = `settle-${host}`;
    if (was === 0 && now === 1) {
      await chrome.scripting.unregisterContentScripts({ ids: [id] }).catch(() => {});
      await chrome.scripting.registerContentScripts([{ id, js: ["content/settle-shim.js"], matches: [`*://${host.includes(":") ? `[${host}]` : host}/*`], runAt: "document_start", world: "MAIN" as any, persistAcrossSessions: false }]).catch(() => {});
    } else if (now === 0) await chrome.scripting.unregisterContentScripts({ ids: [id] }).catch(() => {});
  });
  shimTurn = p;
  return p;
}

async function settle(tabId: number): Promise<void> {
  let last = -1, same = 0;
  for (let i = 0; i < 30 && same < 3; i++) {
    const n = await askTab<number>(tabId, "settle", { first: i === 0 }, 4000);
    same = n === last ? same + 1 : 0;
    last = n;
    await sleep(180);
  }
}

let running = 0;
const queue: Array<() => void> = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_AT_ONCE) await new Promise<void>((r) => queue.push(r));
  running++;
  try { return await fn(); } finally { running--; queue.shift()?.(); }
}

const atHome = (at: string, url: string) => !/^https?:/.test(at) || (isLoopback(at) || isLoopback(url) ? sameSite(at, url) : hostOf(at) === hostOf(url));
const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");
/** Company sign-in passes through other sites, often with a form that posts itself. Wait to come back. */
async function arrive(tabId: number, url: string): Promise<string> {
  const end = Date.now() + 10_000;
  for (;;) {
    await loaded(tabId);
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) throw new Error("The tab was closed.");
    const at = tab.url ?? "";
    if (atHome(at, url)) return at;
    // Never show another site's page as if it were this one.
    if (Date.now() > end) throw new Error(`This page went to ${new URL(at).host}. If you need to sign in there, choose Open to edit, sign in, then come back.`);
    await sleep(150);
  }
}
/** Did one of our tabs leave the page while it was being read? A page can load forever without leaving. */
async function left(tabId: number, was: string, failed = false): Promise<boolean> {
  const t = isManaged(tabId) ? await chrome.tabs.get(tabId).catch(() => null) : null;
  return !!t && !t.active && (!!t.pendingUrl || originPath(t.url) !== originPath(was) || (failed && t.status !== "complete"));
}
const originPath = (url = "") => { try { const u = new URL(url); return u.origin + u.pathname; } catch { return url; } };

/** Load (or reuse) a real tab for the page and read it. */
export function readPage(want: TabWant): Promise<PageSnapshot> {
  return slot(async () => {
    await shim(want.url, 1);
    let e: Entry | undefined;
    try {
      // The shim stays until the app itself has loaded, after any sign-in.
      let at: string;
      try { e = await acquire(want); at = await arrive(e.tabId, want.url); } finally { void shim(want.url, -1); }
      for (let tries = 1; ; tries++) {
        if (tries > 1) at = await arrive(e.tabId, want.url);
        try {
          if (!(await reach(e))) throw new Error("This page could not be opened. Check that the site is running.");
          const failed = await askTab<string | null>(e.tabId, "health", {}, 5000);
          if (failed) throw new Error(failed);
          await settle(e.tabId);
          const page = await askTab<PageSnapshot>(e.tabId, "capture", {}, 40_000);
          if (!(await left(e.tabId, at))) return page;
          if (tries >= 4) throw new Error("This page kept moving to another address, so it could not be read.");
        } catch (err) {
          await sleep(100); // the tab may be about to say that it is leaving
          if (tries >= 4 || !(await left(e.tabId, at, true))) throw err;
        }
      }
    } finally { if (e) release(e); }
  });
}

/** Capture and store. Deployed pages are handed over once and never stored. */
export async function capture(want: TabWant, key = `page:${pageKey(want.url)}`): Promise<Captured> {
  const snapshot = await readPage(want);
  if (snapshot.deployed) return { snapshot };
  await putSnapshot(key, snapshot);
  return { key };
}

const inFlight = new Map<string, { p: Promise<Captured>; again: boolean }>();
handle("pages.capture", ({ url, reload }) => {
  const key = pageKey(url);
  const now = inFlight.get(key);
  // Changes that arrive mid-capture need one more pass, not one each.
  if (now) { now.again = true; return now.p; }
  const job = { again: false, p: null as unknown as Promise<Captured> };
  job.p = (async () => {
    try {
      let out: Captured;
      do { job.again = false; out = await capture({ url, reload }); } while (job.again);
      if ("key" in out) emit({ event: "captured", data: { url: key, key: out.key } });
      return out;
    } catch (e) {
      emit({ event: "capture-failed", data: { url: key, error: (e as Error).message } });
      throw e;
    } finally { inFlight.delete(key); }
  })();
  inFlight.set(key, job);
  return job.p;
});

async function withPage<T>(pick: PagePick, fn: (tabId: number) => Promise<T>, anywhere = false): Promise<T> {
  const e = await acquire({ url: pick.url });
  try {
    await (anywhere ? loaded(e.tabId) : arrive(e.tabId, pick.url));
    if (!(await reach(e))) throw new Error("This page could not be opened.");
    return await fn(e.tabId);
  } finally { release(e); }
}

handle("pages.pick", (p) => withPage(p, (id) => askTab<Picked | null>(id, "pick", { ...p })));
handle("pages.tokens", (p) => withPage(p, async (id) => (await askTab<any>(id, "tokens")) ?? []));
handle("pages.open", (p) => withPage(p, async (id) => {
  const tab = await chrome.tabs.update(id, { active: true });
  if (tab?.windowId !== undefined) await chrome.windows.update(tab.windowId, { focused: true });
  if (p.edit !== false && !atHome(tab?.url ?? "", p.url)) {
    // Editing would block the clicks needed to sign in, so it waits for the way back.
    const e = pool.find((x) => x.tabId === id);
    if (e) { e.edit = true; persist(); }
  } else if (p.edit !== false) {
    await edit(id);
    if (p.pdId !== undefined || p.selector) await askTab(id, "select", { ...p }).catch(() => {});
  }
  return {};
}, true));
async function edit(id: number): Promise<void> {
  routing.activeTabId = id; routing.activatedTabs.add(id); persistRouting();
  await chrome.tabs.sendMessage(id, { type: "ACTIVATE" }).catch(() => {});
}
chrome.tabs.onUpdated.addListener(async (id, change, tab) => {
  if (change.status !== "complete") return;
  await ready;
  const e = pool.find((x) => x.tabId === id && x.edit);
  if (!e || !tab.url || !atHome(tab.url, e.url)) return;
  e.edit = undefined; persist();
  if (tab.active && (await ensureContentScript(id))) await edit(id);
});
handle("pages.clear", async () => { await clearSnapshots(); return {}; });

handle("canvas.open", async ({ origin }) => {
  const url = chrome.runtime.getURL("canvas.html");
  const [open] = await chrome.tabs.query({ url: `${url}*` });
  const to = origin ? `${url}?site=${encodeURIComponent(origin)}` : url;
  if (open?.id) {
    await chrome.tabs.update(open.id, { active: true, ...(origin && !open.url?.includes(encodeURIComponent(origin)) ? { url: to } : {}) });
    await chrome.windows.update(open.windowId, { focused: true });
  } else await chrome.tabs.create({ url: to });
  return {};
});

export async function closeManaged(match: (url: string) => boolean): Promise<void> {
  await ready;
  const gone = pool.filter((e) => match(e.url) && !busy.has(e.tabId));
  pool = pool.filter((e) => !gone.includes(e));
  persist();
  for (const e of gone) {
    const t = await chrome.tabs.get(e.tabId).catch(() => null);
    if (t && !t.active) await chrome.tabs.remove(e.tabId).catch(() => {});
  }
}

chrome.tabs.onRemoved.addListener((id) => { if (isManaged(id)) { pool = pool.filter((e) => e.tabId !== id); persist(); } });
// Opening a managed tab expands the group. Tuck it away again afterwards.
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  await ready;
  if (group === null || isManaged(tabId)) return;
  chrome.tabGroups.update(group, { collapsed: true }).catch(() => {});
});
// Page images the page itself may not read. No cookies are sent.
handle("asset.fetch", async ({ url }) => {
  if (!/^https?:/.test(url)) return {};
  const r = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(8000) });
  const type = r.headers.get("content-type") ?? "";
  if (!r.ok || !/^(image|font|text\/css|application\/(font|x-font|vnd\.ms-fontobject|octet-stream))/.test(type)) return {};
  const blob = await r.blob();
  if (blob.size > 3_000_000) return {};
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { dataUrl: `data:${type.split(";")[0] || "application/octet-stream"};base64,${btoa(bin)}` };
}, { fromPages: true });

void expireSnapshots().catch(() => {});
