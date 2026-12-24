/** Canvas state: the document, page snapshots, selection, view and history. */
import { useSyncExternalStore } from "react";
import { applyOps, emptyCanvas, findNode, newId, walkNodes, type CanvasDoc, type CanvasNode, type CanvasOp } from "../../companion/src/canvas-model";
import type { ProjectInfo, VariantSet } from "../../companion/src/protocol";
import type { CommentAnchor } from "../../companion/src/comments-model";
import { app, onApp, rpc, type CompanionStatus, type Picked } from "../shared/app";
import { getSnapshot, type PageSnapshot } from "../shared/snapshot";
import { fingerprint } from "../shared/fingerprint";
import type { PageToken } from "../shared/types";
import { isLocalUrl, originOf, sameSite } from "../shared/urls";

export type Tool = "select" | "hand" | "frame" | "rect" | "ellipse" | "line" | "text" | "note" | "pen" | "comment";
export interface Shot { snap?: PageSnapshot; busy?: boolean; error?: string; stale?: boolean }
export interface PageHit { node: string; key: string; url: string; pdId: number; session: string; print: CommentAnchor["fingerprint"]; picked?: Picked; loading?: boolean; error?: string }
export interface View { x: number; y: number; z: number }
type Source = { kind: "project"; file: string } | { kind: "site"; origin: string; via?: string } | { kind: "browser"; origin: string };

export interface CanvasState {
  ready: boolean;
  source: Source | null;
  doc: CanvasDoc;
  problem?: string;
  project: ProjectInfo | null;
  status: CompanionStatus;
  /** Site that page routes load from */
  base: string;
  shots: Record<string, Shot>;
  tokens: PageToken[];
  selection: string[];
  hit: PageHit | null;
  tool: Tool;
  view: View;
  expanded: Record<string, boolean>;
  /** Pages showing their Before beside them */
  compare: Record<string, boolean>;
  variants: VariantSet[];
  notice?: { text: string; bad?: boolean };
  images: Record<string, string>;
  canUndo: boolean;
  canRedo: boolean;
}

const params = new URLSearchParams(location.search);
let s: CanvasState = {
  ready: false, source: null, doc: emptyCanvas(), project: null, status: { state: "searching", projects: [] }, base: params.get("site") ?? "",
  shots: {}, tokens: [], selection: [], hit: null, tool: "select", view: { x: 80, y: 80, z: 0.5 }, expanded: {}, compare: {}, variants: [], images: {}, canUndo: false, canRedo: false,
};
const subs = new Set<() => void>();
export const get = () => s;
export function set(p: Partial<CanvasState>): void { s = { ...s, ...p }; subs.forEach((f) => f()); }
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function use<T>(pick: (s: CanvasState) => T): T { return useSyncExternalStore(subscribe, () => pick(s)); }

let noticeTimer = 0;
export function notify(text: string, bad = false): void {
  set({ notice: { text, bad } });
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => set({ notice: undefined }), bad ? 9000 : 4000);
}
export const fail = (e: unknown) => notify((e as Error)?.message ?? String(e), true);
export const readonly = () => s.source?.kind === "site";

// --- Document edits ---

/** Last copy the file is known to hold; `doc` adds edits still on their way. */
let truth: CanvasDoc = s.doc;
let pending: CanvasOp[][] = [];
let undo: CanvasOp[][] = [], redo: CanvasOp[][] = [];
let sending: Promise<unknown> = Promise.resolve();

function rebuild(): void {
  let doc = truth;
  for (const ops of pending) { try { doc = applyOps(doc, ops).doc; } catch { /* its node was removed by someone else */ } }
  const ids = new Set<string>();
  walkNodes(doc.nodes, (n) => { ids.add(n.id); });
  set({ doc, selection: s.selection.every((id) => ids.has(id)) ? s.selection : s.selection.filter((id) => ids.has(id)), canUndo: undo.length > 0, canRedo: redo.length > 0 });
}
function accept(doc: CanvasDoc) { truth = doc; rebuild(); }

function send(ops: CanvasOp[]): void {
  pending.push(ops);
  const src = s.source;
  sending = sending.then(async () => {
    try {
      if (src?.kind === "project") { const r = await rpc("canvas.apply", { file: src.file, ops }); pending = pending.filter((p) => p !== ops); accept(r.doc); }
      else {
        const doc = applyOps(truth, ops).doc;
        if (src?.kind === "browser") await chrome.storage.local.set({ [`canvas:${src.origin}`]: doc });
        pending = pending.filter((p) => p !== ops); accept(doc);
      }
    } catch (e) { pending = pending.filter((p) => p !== ops); rebuild(); fail(e); }
  });
}
export function commit(ops: CanvasOp[]): boolean {
  if (!ops.length) return true;
  if (readonly()) { notify("This canvas is view only."); return false; }
  try {
    const { inverse } = applyOps(s.doc, ops);
    undo.push(inverse); if (undo.length > 200) undo.shift();
    redo = [];
    send(ops); rebuild();
    return true;
  } catch (e) { fail(e); return false; }
}
function step(from: CanvasOp[][], to: CanvasOp[][]): void {
  const ops = from.pop();
  if (!ops) return;
  try { to.push(applyOps(s.doc, ops).inverse); send(ops); rebuild(); } catch { rebuild(); notify("That step no longer applies, because the design changed."); }
}
export const undoStep = () => step(undo, redo);
export const redoStep = () => step(redo, undo);

export const node = (id: string) => findNode(s.doc, id);
export const selected = (): CanvasNode[] => s.selection.map((id) => node(id)?.node).filter((n): n is CanvasNode => !!n);
export function select(ids: string[], hit: PageHit | null = null): void { set({ selection: ids, hit }); }

/** Fresh ids throughout, so a copy never clashes. */
export function cloneNode(n: CanvasNode): CanvasNode {
  const map = new Map<string, string>();
  const c = structuredClone(n);
  walkNodes([c], (x) => { const id = newId(x.type[0]); map.set(x.id, id); x.id = id; });
  walkNodes([c], (x) => { if (x.ref && map.has(x.ref)) x.ref = map.get(x.ref); });
  return c;
}

// --- Pages ---

export const pageUrl = (route: string, base = s.base) => (base ? new URL(route, base).href : "");
export const serverOf = (id: string, p = s.project) => originOf(p?.workspaces.find((w) => w.id === id)?.server.url ?? "");
export const isDeployed = () => !!s.base && !isLocalUrl(s.base);

function shot(key: string, p: Shot) { set({ shots: { ...s.shots, [key]: { ...s.shots[key], ...p } } }); }

/** Show the stored picture at once, then read the page again if asked. */
export async function showStored(key: string): Promise<boolean> {
  if (s.shots[key]?.snap) return true;
  const snap = await getSnapshot(key).catch(() => null);
  if (snap) { shot(key, { snap, stale: true }); return true; }
  return false;
}
export async function capturePage(url: string, reload = false): Promise<void> {
  const key = `page:${url}`;
  shot(key, { busy: true, error: undefined });
  try {
    const r = await app("pages.capture", { url, reload });
    const snap = "snapshot" in r ? r.snapshot : await getSnapshot(r.key);
    shot(key, { snap: snap ?? s.shots[key]?.snap, busy: false, stale: false, error: undefined });
    rematch(key);
    if (snap && !s.tokens.length) void loadTokens(url);
  } catch (e) { shot(key, { busy: false, error: (e as Error).message }); }
}
async function loadTokens(url: string) { const t = await app("pages.tokens", { url }).catch(() => []); if (t.length) set({ tokens: t }); }

/** Snapshot documents on screen, by key. */
export const frames = new Map<string, Document>();

/** After a new picture, keep the same element selected or clear it. */
export function rematch(key: string): void {
  const h = s.hit;
  if (!h || h.key !== key) return;
  const snap = s.shots[key]?.snap;
  if (!snap) return;
  if (snap.session === h.session) { void pick(h.node, key, h.url, h.pdId, h.print, snap.session); return; }
  const doc = new DOMParser().parseFromString(snap.html, "text/html");
  void import("../shared/fingerprint").then(({ locate }) => {
    const el = locate(doc, { fingerprint: h.print });
    if (s.hit !== h) return;
    if (!el) { set({ hit: null }); notify("The selected element is no longer on that page."); return; }
    void pick(h.node, key, h.url, Number(el.getAttribute("data-pd-id")), h.print, snap.session);
  });
}
export async function pick(nodeId: string, key: string, url: string, pdId: number, print: CommentAnchor["fingerprint"], session: string): Promise<void> {
  const hit: PageHit = { node: nodeId, key, url, pdId, session, print, loading: true, picked: s.hit?.pdId === pdId && s.hit.key === key ? s.hit.picked : undefined };
  set({ selection: [nodeId], hit });
  try {
    const picked = await app("pages.pick", { url, pdId, session, fingerprint: print });
    if (s.hit !== hit) return;
    set({ hit: { ...hit, loading: false, picked: picked ?? undefined, error: picked ? undefined : "This element is not on the live page any more. Refresh the page." } });
  } catch (e) { if (s.hit === hit) set({ hit: { ...hit, loading: false, error: (e as Error).message } }); }
}
export const pickElement = (nodeId: string, key: string, url: string, el: Element, session: string) => pick(nodeId, key, url, Number(el.getAttribute("data-pd-id")), fingerprint(el), session);

let opened: string | null = null;
export async function openPage(url: string, hit: PageHit | null): Promise<void> {
  opened = url;
  await app("pages.open", { url, pdId: hit?.pdId, session: hit?.session, fingerprint: hit?.print }).catch(fail);
}

/** Put a variant on a real page: its own server, or its code in the working copy. */
export async function openVariant(key: string): Promise<void> {
  const [set, variant] = key.slice("variant:".length).split("/");
  const r = await rpc("variants.show", { set, variant });
  if (!r.ok) throw new Error(`You edited the same lines in ${r.conflicts.join(", ")}. Nothing was changed.`);
  const found = (await rpc("variants.list", {})).find((x) => x.id === set);
  const url = found?.variants.find((x) => x.id === variant)?.url ?? (found ? pageUrl(found.route) : "");
  if (url) await app("pages.open", { url });
}

export const pageNodes = (): CanvasNode[] => { const out: CanvasNode[] = []; walkNodes(s.doc.nodes, (n) => { if (n.type === "page") out.push(n); }); return out; };

/** Pages on screen first, then the rest. */
export function refreshPages(reload: boolean, onScreen: (id: string) => boolean): void {
  const pages = pageNodes().filter((n) => n.route && s.base);
  for (const n of pages) { const k = `page:${pageUrl(n.route!)}`; if (s.shots[k]?.snap) shot(k, { stale: true }); }
  pages.sort((a, b) => Number(onScreen(b.id)) - Number(onScreen(a.id)));
  for (const n of pages) void capturePage(pageUrl(n.route!), reload);
}

export async function imageOf(src: string): Promise<void> {
  if (s.images[src] !== undefined || src.startsWith("data:") || s.source?.kind !== "project") return;
  set({ images: { ...s.images, [src]: "" } });
  const r = await rpc("canvas.readImage", { src }).catch(() => null);
  if (r) set({ images: { ...s.images, [src]: r.dataUrl } });
}
export async function saveImage(dataUrl: string): Promise<string> {
  if (s.source?.kind !== "project") return dataUrl;
  const { src } = await rpc("canvas.saveImage", { dataUrl });
  set({ images: { ...s.images, [src]: dataUrl } });
  return src;
}

// --- Loading ---

const viewKey = (src: Source | null) => (src ? `canvasView:${src.kind === "project" ? `${s.project?.path}:${src.file}` : src.origin}` : "");
let viewTimer = 0;
export function setView(view: View): void {
  set({ view });
  clearTimeout(viewTimer);
  // Kept in this browser, never in the file, so looking around makes no Git diff.
  viewTimer = window.setTimeout(() => { if (s.source) void chrome.storage.local.set({ [viewKey(s.source)]: s.view }); }, 400);
}

async function openSource(source: Source, doc: CanvasDoc, problem?: string): Promise<void> {
  undo = []; redo = []; pending = []; truth = doc;
  const k = viewKey(source);
  const view = (await chrome.storage.local.get(k))[k] as View | undefined;
  set({ source, doc, problem, ready: true, selection: [], hit: null, canUndo: false, canRedo: false, ...(view ? { view } : {}) });
}
export async function openFile(file: string): Promise<void> {
  const r = await rpc("canvas.get", { file });
  await openSource({ kind: "project", file: r.file }, r.doc, r.error);
}

function workingBase(p: ProjectInfo | null): string {
  if (!p) return "";
  return serverOf(p.active, p) || serverOf("checkout", p);
}
function setProject(p: ProjectInfo) {
  const was = s.base;
  set({ project: p });
  const b = workingBase(p);
  if (b && s.source?.kind === "project" && !sameSite(b, was)) { set({ base: b, tokens: [], hit: null }); refreshPages(false, () => true); }
}

let loading: Promise<void> | null = null;
export function load(): Promise<void> { return (loading ??= doLoad().finally(() => { loading = null; })); }
async function doLoad(): Promise<void> {
  const site = params.get("site");
  const status = await app("companion.status", {}).catch(() => s.status);
  set({ status });
  if (site && !isLocalUrl(site)) {
    const r = await app("site.canvas", { origin: site });
    if (r.doc) { set({ base: site }); await openSource({ kind: "site", origin: site, via: r.via }, r.doc); return; }
    if (s.source) return;
    notify(r.reason ?? "This site has no canvas.");
  }
  if (status.state === "connected" && (!site || isLocalUrl(site))) {
    const project = await rpc("project.info", {});
    set({ project, base: workingBase(project) || s.base, variants: await rpc("variants.list", {}) });
    if (s.source?.kind !== "project") await openFile(project.canvases[0] ?? "design/home.canvas.json");
    return;
  }
  const origin = site ?? "";
  if (s.source?.kind === "browser") return;
  const k = `canvas:${origin}`;
  await openSource({ kind: "browser", origin }, ((await chrome.storage.local.get(k))[k] as CanvasDoc | undefined) ?? emptyCanvas());
}

export function start(onScreen: (id: string) => boolean): () => void {
  void load().catch(fail);
  const off = onApp((e) => {
    if (e.event === "status") { const was = s.status.state; set({ status: e.data, ...(e.data.state !== "connected" ? { project: null } : {}) }); if (e.data.state === "connected" && was !== "connected") void load().catch(fail); }
    if (e.event === "captured" && e.data.key && !e.data.key.startsWith("page:")) void getSnapshot(e.data.key).then((snap) => snap && shot(e.data.key!, { snap, busy: false, error: undefined, stale: false }));
    if (e.event === "capture-failed" && e.data.url.startsWith("variant:")) shot(e.data.url, { busy: false, error: e.data.error });
    if (e.event !== "companion") return;
    const c = e.data;
    if (c.event === "project") setProject(c.data);
    if (c.event === "variants") set({ variants: c.data });
    if (c.event === "canvas" && s.source?.kind === "project" && c.data.file === s.source.file) {
      if (c.data.error) set({ problem: c.data.error });
      else {
        set({ problem: undefined });
        const before = truth;
        // Our own edits are confirmed by their replies; mixing both would double-apply them.
        if (c.data.by !== "you" || !pending.length) accept(c.data.doc);
        placeBuilt(before, c.data.doc);
      }
    }
    if (c.event === "code-changed" && c.data.url && sameSite(c.data.url, s.base)) refreshPages(c.data.needsReload, onScreen);
    if (c.event === "checkout-changed") for (const [route, on] of Object.entries(s.compare)) if (on) void capturePage(pageUrl(route, serverOf("checkout")), true);
  });
  // Coming back from a real tab: show what was done there.
  const back = () => { if (document.hidden || !opened) return; const u = opened; opened = null; void capturePage(u); };
  document.addEventListener("visibilitychange", back);
  return () => { off(); document.removeEventListener("visibilitychange", back); };
}

/** A finished design gets its real page beside it. */
function placeBuilt(was: CanvasDoc, now: CanvasDoc): void {
  for (const n of now.nodes) {
    const old = findNode(was, n.id)?.node;
    if (n.status !== "built" || old?.status === "built" || !old || !n.route || n.type === "page") continue;
    if (pageNodes().some((p) => p.route === n.route)) continue;
    commit([{ op: "add", node: { id: newId("page"), type: "page", route: n.route, x: (n.x ?? 0) + (n.width ?? 1440) + 80, y: n.y ?? 0 } }]);
    void capturePage(pageUrl(n.route), true);
  }
}

export function addPages(routes: string[]): void {
  const pages = pageNodes();
  let x = pages.length ? Math.max(...pages.map((p) => (p.x ?? 0) + (p.width ?? s.shots[`page:${pageUrl(p.route!)}`]?.snap?.width ?? 1440))) + 80 : 0;
  const y = pages[0]?.y ?? 0;
  const ops: CanvasOp[] = [];
  for (const route of routes) { if (pages.some((p) => p.route === route)) continue; ops.push({ op: "add", node: { id: newId("page"), type: "page", route, x, y } }); x += 1520; }
  if (commit(ops)) for (const o of ops) if (o.op === "add") void capturePage(pageUrl(o.node.route!));
}
