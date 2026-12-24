/**
 * Review comments. Every event is saved here first, then sent to Git when
 * the companion is connected, so a failed push never loses feedback.
 */
import { foldComments, parseCommentsFile, parseEvent, type CommentEvent } from "../../companion/src/comments-model";
import { validateCanvas, type CanvasDoc } from "../../companion/src/canvas-model";
import type { CommentsView, SitePointer } from "../shared/app";
import { isLocalUrl, originOf, pathOf } from "../shared/urls";
import { emit, handle } from "./bus";
import { callCompanion, companionStatus, onCompanion, onCompanionOpen } from "./companion-client";
import { ensureContentScript } from "./inject";
import { currentProject, onKept } from "./session";
import { askTab, isManaged } from "./tab-pool";

interface Box { events: CommentEvent[]; unsent: string[] }
const boxKey = (scope: string) => `comments:${scope}`;
const SITES = "commentSites", NAME = "commentName", FIXING = "commentFixing";

const get = async <T>(k: string, d: T): Promise<T> => ((await chrome.storage.local.get(k))[k] as T) ?? d;
const sites = () => get<Record<string, SitePointer>>(SITES, {});
const load = (scope: string) => get<Box>(boxKey(scope), { events: [], unsent: [] });

// Writes to one box happen in turn, or two quick comments could drop one.
let chain: Promise<unknown> = Promise.resolve();
function locked<T>(fn: () => Promise<T>): Promise<T> { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; }

const repoKey = (url: string) => url.replace(/^git@([^:]+):/, "https://$1/").replace(/^https:\/\/[^@/]+@/, "https://").replace(/\.git$/, "").toLowerCase();

/** Comments belong to a repo once known, so localhost and staging share them. */
async function scopeOf(url: string): Promise<{ scope: string; repo?: string }> {
  const origin = originOf(url);
  const site = (await sites())[origin];
  if (site?.confirmed) return { scope: repoKey(site.repo), repo: site.repo };
  if (isLocalUrl(url) || url.startsWith(chrome.runtime.getURL(""))) {
    const remote = currentProject()?.remote;
    if (remote) return { scope: repoKey(remote) };
    if (currentProject()) return { scope: `project:${currentProject()!.path}` };
  }
  return { scope: origin };
}

async function activeTab() { const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); return t ?? null; }
async function urlOr(url?: string): Promise<string> { return url ?? (await activeTab())?.url ?? ""; }

const syncErrors = new Map<string, string>();

async function add(scope: string, events: CommentEvent[], send = true): Promise<number> {
  return locked(async () => {
    const box = await load(scope);
    const have = new Set(box.events.map((e) => e.id));
    const fresh = events.filter((e) => !have.has(e.id));
    if (fresh.length) {
      box.events.push(...fresh);
      if (send) box.unsent.push(...fresh.map((e) => e.id));
      await chrome.storage.local.set({ [boxKey(scope)]: box });
    }
    return fresh.length;
  });
}

const syncing = new Map<string, Promise<void>>();
function sync(scope: string, repo?: string): Promise<void> {
  if (companionStatus().state !== "connected" || (!repo && !scope.startsWith("https://"))) return Promise.resolve();
  let p = syncing.get(scope);
  if (!p) {
    p = (async () => {
      try {
        const box = await load(scope);
        const out = box.events.filter((e) => box.unsent.includes(e.id));
        if (out.length) {
          await callCompanion("comments.add", { events: out, repo });
          const sent = new Set(out.map((e) => e.id));
          await locked(async () => { const b = await load(scope); b.unsent = b.unsent.filter((id) => !sent.has(id)); await chrome.storage.local.set({ [boxKey(scope)]: b }); });
        }
        const { events } = await callCompanion("comments.list", { repo });
        await add(scope, events.map(parseEvent).filter((e): e is CommentEvent => !!e), false);
        syncErrors.delete(scope);
      } catch (e) { syncErrors.set(scope, (e as Error).message); }
      finally { syncing.delete(scope); }
    })();
    syncing.set(scope, p);
  }
  return p;
}

async function me(): Promise<string> { return currentProject()?.identity ?? (await get(NAME, "")); }

async function view(url: string): Promise<CommentsView> {
  const { scope, repo } = await scopeOf(url);
  const box = await load(scope);
  const site = (await sites())[originOf(url)] ?? null;
  return {
    scope, threads: foldComments(box.events), me: await me(), site, unsent: box.unsent.length,
    canSync: companionStatus().state === "connected" && (!!repo || scope.startsWith("https://")), syncError: syncErrors.get(scope),
  };
}

/** Pages where the user has turned comments on this session. */
const watched = new Set<string>();
const watching = chrome.storage.session.get("commentWatch").then((r) => { for (const o of r.commentWatch ?? []) watched.add(o); });

async function paint(tab: chrome.tabs.Tab | null): Promise<void> {
  await watching;
  if (!tab?.id || !tab.url || !watched.has(originOf(tab.url)) || isManaged(tab.id)) return;
  if (!(await ensureContentScript(tab.id))) return;
  const v = await view(tab.url);
  const path = pathOf(tab.url);
  const pins = v.threads.map((t, i) => ({ id: t.id, number: i + 1, anchor: t.anchor, resolved: t.resolved })).filter((p) => !p.anchor.canvas && !p.resolved && p.anchor.path === path);
  await askTab(tab.id, "pins", { pins, version: v.site?.version }, 5000).catch(() => {});
}
async function changed(scope: string) { emit({ event: "comments", data: { scope } }); await paint(await activeTab()); }
chrome.tabs.onUpdated.addListener((_id, i, tab) => { if (tab.active && (i.status === "complete" || i.url)) void paint(tab); });
chrome.tabs.onActivated.addListener(async ({ tabId }) => { void paint(await chrome.tabs.get(tabId).catch(() => null)); });

handle("comments.view", async ({ url, sync: wanted }) => {
  const at = await urlOr(url);
  const origin = originOf(at);
  if (/^https?:/.test(at) && !watched.has(origin)) { watched.add(origin); void chrome.storage.session.set({ commentWatch: [...watched] }); }
  const { scope, repo } = await scopeOf(at);
  if (wanted) { await sync(scope, repo); }
  void paint(await activeTab());
  return view(at);
});

async function record(url: string, events: CommentEvent[]): Promise<void> {
  const { scope, repo } = await scopeOf(url);
  await add(scope, events);
  await changed(scope);
  void sync(scope, repo).then(() => changed(scope));
}
handle("comments.add", async ({ url, events }) => {
  const clean = events.map(parseEvent).filter((e): e is CommentEvent => !!e);
  await record(await urlOr(url), clean);
  return {};
});

const id = () => crypto.randomUUID();
handle("comments.new", async ({ text, anchor }, sender) => {
  const author = await me();
  if (!author) throw new Error("Add your name in the Comments tab first.");
  const url = sender.tab?.url ?? (await urlOr());
  const thread = id();
  const e = parseEvent({ id: thread, thread, at: new Date().toISOString(), author, kind: "comment", text, anchor });
  if (!e) throw new Error("That comment could not be saved.");
  await record(url, [e]);
  return {};
}, { fromPages: true });
handle("comments.openPin", ({ thread }) => { emit({ event: "open-thread", data: { thread } }); return {}; }, { fromPages: true });

handle("comments.place", async () => {
  const t = await activeTab();
  if (!t?.id || !(await ensureContentScript(t.id))) throw new Error("Comments cannot be added to this page.");
  await askTab(t.id, "pins-place");
  return {};
});
handle("comments.reveal", async ({ thread }) => {
  const t = await activeTab();
  if (!t?.id || !t.url) return { found: false };
  const v = await view(t.url);
  const c = v.threads.find((x) => x.id === thread);
  if (!c) return { found: false };
  if (pathOf(t.url) !== c.anchor.path) {
    await chrome.tabs.update(t.id, { url: originOf(t.url) + c.anchor.path });
    return { found: true };
  }
  return askTab(t.id, "pins-reveal", { thread }).catch(() => ({ found: false }));
});
handle("comments.name", async ({ name }) => { await chrome.storage.local.set({ [NAME]: name.trim().slice(0, 120) }); return {}; });

handle("comments.export", async ({ url }) => {
  const at = await urlOr(url);
  const { scope } = await scopeOf(at);
  const box = await load(scope);
  return { text: JSON.stringify({ chromoComments: 1, site: originOf(at), events: box.events }, null, 2), name: `${new URL(at).hostname}.chromo-comments.json` };
});
handle("comments.import", async ({ url, text }) => {
  const at = await urlOr(url);
  const { scope, repo } = await scopeOf(at);
  const added = await add(scope, parseCommentsFile(text));
  await changed(scope);
  void sync(scope, repo).then(() => changed(scope));
  return { added };
});

// --- Comment to code: resolve once the fix is kept ---

handle("comments.fixing", async ({ thread }) => {
  const { scope, repo } = await scopeOf(await urlOr());
  const all = await get<any[]>(FIXING, []);
  await chrome.storage.local.set({ [FIXING]: [...all.filter((f) => f.thread !== thread), { thread, scope, repo, project: currentProject()?.path }] });
  return {};
});
async function resolveKept(files: string[]): Promise<void> {
  const all = await get<any[]>(FIXING, []);
  const mine = all.filter((f) => f.project === currentProject()?.path);
  if (!mine.length) return;
  await chrome.storage.local.set({ [FIXING]: all.filter((f) => !mine.includes(f)) });
  const author = (await me()) || "Unknown";
  for (const f of mine) {
    await add(f.scope, [{ id: id(), thread: f.thread, at: new Date().toISOString(), author, kind: "resolve", ref: files.length ? `Changed ${files.slice(0, 5).join(", ")}` : undefined }]);
    void sync(f.scope, f.repo).then(() => changed(f.scope));
  }
}
async function dropFixing(): Promise<void> {
  const all = await get<any[]>(FIXING, []);
  await chrome.storage.local.set({ [FIXING]: all.filter((f) => f.project !== currentProject()?.path) });
}

// --- chromo.json: read only when the user asks ---

const REPO = /^(https:\/\/[^\s/@:]+(:\d+)?\/[^\s]+|git@[\w.-]+:[^\s]+)$/;
function parsePointer(text: string, origin: string): SitePointer | null {
  let v: any;
  try { v = JSON.parse(text); } catch { return null; }
  if (v?.chromo !== 1 || typeof v.repo !== "string" || !REPO.test(v.repo) || v.repo.includes("..")) return null;
  const str = (x: unknown) => (typeof x === "string" && x.length < 500 ? x : undefined);
  const canvas = str(v.canvas);
  let canvasUrl = str(v.canvasUrl);
  if (canvasUrl && originOf(new URL(canvasUrl, origin).href) !== origin) canvasUrl = undefined;
  return { origin, repo: v.repo, canvas: canvas && /^[\w./-]+\.canvas\.json$/.test(canvas) && !canvas.includes("..") && !canvas.startsWith("/") ? canvas : undefined, canvasUrl, version: str(v.version)?.slice(0, 100), confirmed: false };
}
handle("site.check", async () => {
  const t = await activeTab();
  const origin = originOf(t?.url ?? "");
  if (!t?.id || !/^https?:/.test(origin) || !(await ensureContentScript(t.id))) throw new Error("Open the site first.");
  const text = await askTab<string | null>(t.id, "site-file", { path: "/chromo.json" });
  const p = text ? parsePointer(text, origin) : null;
  if (!p) return null;
  const all = await sites();
  p.confirmed = all[origin]?.confirmed === true && all[origin].repo === p.repo;
  await chrome.storage.local.set({ [SITES]: { ...all, [origin]: p } });
  return p;
});
handle("site.confirm", async ({ yes }) => {
  const origin = originOf((await activeTab())?.url ?? "");
  const all = await sites();
  const p = all[origin];
  if (!p) return {};
  if (!yes) { delete all[origin]; await chrome.storage.local.set({ [SITES]: all }); return {}; }
  const old = await load(origin);
  p.confirmed = true;
  await chrome.storage.local.set({ [SITES]: all });
  // Comments made before linking move with the site.
  if (old.events.length) { await add(repoKey(p.repo), old.events); await chrome.storage.local.remove(boxKey(origin)); }
  await changed(repoKey(p.repo));
  return {};
});

handle("site.canvas", async ({ origin }): Promise<{ doc: CanvasDoc | null; reason?: string; via?: "git" | "site" }> => {
  const p = (await sites())[origin];
  if (!p?.confirmed) return { doc: null, reason: "This site is not connected to a canvas yet. Open its Comments tab and choose Connect." };
  if (companionStatus().state === "connected" && p.canvas) {
    try { return { doc: validateCanvas((await callCompanion("comments.canvas", { repo: p.repo, file: p.canvas })).doc), via: "git" }; }
    catch (e) { if (!p.canvasUrl) return { doc: null, reason: (e as Error).message }; }
  }
  if (!p.canvasUrl) return { doc: null, reason: "This site does not publish its canvas. You can still comment on pages and export the comments." };
  const tab = (await chrome.tabs.query({ url: `${origin}/*` }))[0];
  if (!tab?.id || !(await ensureContentScript(tab.id))) return { doc: null, reason: "Keep the site open in a tab so its canvas can be read with your sign-in." };
  const text = await askTab<string | null>(tab.id, "site-file", { path: p.canvasUrl });
  if (!text) return { doc: null, reason: "The published canvas could not be read." };
  let doc: CanvasDoc;
  try { doc = validateCanvas(JSON.parse(text)); } catch (e) { return { doc: null, reason: `The published canvas is not valid: ${(e as Error).message}` }; }
  if (!doc.allowedOrigins?.includes(origin)) return { doc: null, reason: "The published canvas does not list this site, so it was not opened." };
  // Images are published beside the canvas.
  const images: Array<{ src?: string }> = [];
  const walk = (ns: any[]) => ns.forEach((n) => { if (n.type === "image" && n.src && !/^data:/.test(n.src)) images.push(n); if (n.children) walk(n.children); });
  walk(doc.nodes);
  const base = new URL(p.canvasUrl, origin);
  await Promise.all(images.slice(0, 60).map(async (n) => {
    const u = new URL(n.src!.replace(/^design\//, ""), base);
    n.src = u.origin === origin ? (await askTab<string | null>(tab.id!, "site-file", { path: u.pathname, image: true }).catch(() => null)) ?? undefined : undefined;
  }));
  return { doc, via: "site" };
});

onCompanionOpen(() => { void (async () => { const u = await urlOr(); if (/^https?:/.test(u) && watched.has(originOf(u))) { const s = await scopeOf(u); await sync(s.scope, s.repo); await changed(s.scope); } })(); });
onCompanion((e) => { if (e.event === "project" && e.data.mode === "none") void dropFixing(); });
onKept(resolveKept);
