/**
 * v2 calls between the extension's own pages, its content scripts and the
 * background worker. Kept apart from messages.ts, which drives page editing.
 */
import type { CompanionEvent, Method, Methods, PageContext } from "../../companion/src/protocol";
import type { CanvasDoc } from "../../companion/src/canvas-model";
import type { CommentAnchor, CommentEvent, CommentThread } from "../../companion/src/comments-model";
import type { ElementData, PageToken } from "./types";
import type { PageSnapshot } from "./snapshot";

export interface CompanionStatus {
  state: "unpaired" | "searching" | "connected" | "wrong-code";
  name?: string;
  path?: string;
  /** Every project running on this computer */
  projects: Array<{ name: string; path: string }>;
}

/** Local snapshots are read back from IndexedDB by key; deployed ones travel once. */
export type Captured = { key: string } | { snapshot: PageSnapshot };

export interface PagePick { url: string; pdId?: number; session?: string; fingerprint?: CommentAnchor["fingerprint"]; selector?: string }
export interface Picked { data: ElementData; context: PageContext }

export type BeforeStatus = "off" | "updating" | "ready" | "missing";
export interface BeforeInfo { status: BeforeStatus; error?: string; url?: string }

export interface SitePointer { origin: string; repo: string; canvas?: string; canvasUrl?: string; version?: string; confirmed: boolean }
export interface CommentsView {
  scope: string;
  threads: CommentThread[];
  me: string;
  site: SitePointer | null;
  /** Events saved here but not on Git yet */
  unsent: number;
  canSync: boolean;
  syncError?: string;
}

/** The one-time setup that lets us start projects without a terminal. */
export interface HelperState {
  state: "missing" | "ready" | "outdated";
  projects: Array<{ name: string; path: string; missing?: boolean; running?: boolean }>;
}

export interface AppApi {
  "helper.status": [{}, HelperState];
  /** Opens a system folder dialog. `added` is null when cancelled */
  "helper.add": [{}, HelperState & { added: string | null }];
  "helper.remove": [{ path: string }, HelperState];
  "helper.start": [{ path: string }, CompanionStatus];

  "companion.status": [{}, CompanionStatus];
  "companion.pair": [{ code: string }, CompanionStatus];
  "companion.forget": [{}, CompanionStatus];
  "companion.use": [{ path: string }, CompanionStatus];
  "companion.rpc": [{ method: Method; params: unknown }, unknown];

  "pages.capture": [{ url: string; reload?: boolean }, Captured];
  "pages.pick": [PagePick, Picked | null];
  "pages.open": [PagePick & { edit?: boolean }, {}];
  "pages.tokens": [{ url: string }, PageToken[]];
  "pages.clear": [{}, {}];
  /** The tab being worked on, wherever this is asked from */
  "tab.working": [{}, { id: number; url: string } | null];

  "canvas.open": [{ origin?: string }, {}];

  "before.show": [{ on: boolean }, BeforeInfo];
  "before.info": [{}, BeforeInfo];
  "before.frame": [{}, { html: string; x: number; y: number } | null];
  "before.open": [{}, {}];

  "asset.fetch": [{ url: string }, { dataUrl?: string }];

  "comments.view": [{ url?: string; sync?: boolean }, CommentsView];
  "comments.add": [{ url?: string; events: CommentEvent[] }, {}];
  "comments.new": [{ text: string; anchor: CommentAnchor }, {}];
  "comments.place": [{ on: boolean }, {}];
  "comments.reveal": [{ thread: string }, { found: boolean }];
  "comments.name": [{ name: string }, {}];
  "comments.export": [{ url?: string }, { text: string; name: string }];
  "comments.import": [{ url?: string; text: string }, { added: number }];
  "comments.fixing": [{ thread: string }, {}];
  "comments.openPin": [{ thread: string }, {}];

  "site.check": [{}, SitePointer | null];
  "site.confirm": [{ yes: boolean }, {}];
  "site.canvas": [{ origin: string }, { doc: CanvasDoc | null; reason?: string; via?: "git" | "site" }];
}

export type AppMethod = keyof AppApi;

export type AppEvent =
  | { event: "status"; data: CompanionStatus }
  | { event: "companion"; data: CompanionEvent }
  /** A page was captured again; views showing it should reload it */
  | { event: "captured"; data: { url: string; key?: string } }
  | { event: "capture-failed"; data: { url: string; error: string } }
  | { event: "before"; data: BeforeInfo }
  | { event: "comments"; data: { scope: string } }
  | { event: "open-thread"; data: { thread: string } };

export interface AppRequest { type: "APP"; method: AppMethod; params: unknown }
export type AppReply = { ok: true; data: unknown } | { ok: false; error: string };

export async function app<M extends AppMethod>(method: M, params: AppApi[M][0]): Promise<AppApi[M][1]> {
  const r = (await chrome.runtime.sendMessage({ type: "APP", method, params })) as AppReply | undefined;
  if (!r) throw new Error("Page Designer is still starting. Try again.");
  if (!r.ok) throw new Error(r.error);
  return r.data as AppApi[M][1];
}

/** Call the companion (`npx chromo`). */
export const rpc = <M extends Method>(method: M, params: Methods[M]["params"]): Promise<Methods[M]["result"]> =>
  app("companion.rpc", { method, params }) as Promise<Methods[M]["result"]>;

export function onApp(fn: (e: AppEvent) => void): () => void {
  const l = (m: any) => { if (m?.type === "APP_EVENT") fn(m as AppEvent); };
  chrome.runtime.onMessage.addListener(l);
  return () => chrome.runtime.onMessage.removeListener(l);
}
