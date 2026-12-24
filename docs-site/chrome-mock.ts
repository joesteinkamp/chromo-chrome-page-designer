/**
 * Stands in for the `chrome` extension APIs, the background worker and the
 * companion, so stories can run the extension's real code on a normal page.
 */
import type { AppApi, AppEvent, AppMethod } from "../src/shared/app";
import type { Method, Methods } from "../companion/src/protocol";

type Answer<P, R> = R | ((params: P) => R | Promise<R>);
export interface Mock {
  /** Answers from the background worker, by method */
  app: { [M in AppMethod]?: Answer<AppApi[M][0], AppApi[M][1]> };
  /** Answers from the companion, by method */
  rpc: { [M in Method]?: Answer<Methods[M]["params"], Methods[M]["result"]> };
  /** Answers to page editing messages, by type */
  messages: Record<string, (message: any) => unknown>;
  storage: Record<string, unknown>;
  tab: { id: number; url: string; status: string } | null;
  /** Deliver a message as if another part of the extension sent it. Returns the reply */
  tell(message: object): Promise<any>;
  event(e: AppEvent): Promise<any>;
}
/** An answer that never comes, for loading states. */
export const never = <T,>(): Promise<T> => new Promise<T>(() => {});
export const refuse = (message: string) => (): never => { throw new Error(message); };

export function installChrome(): Mock {
  const listeners = new Set<(m: any, s: any, reply: (v: any) => void) => unknown>();
  const event = () => ({ addListener() {}, removeListener() {} });
  const m: Mock = {
    app: {}, rpc: {}, messages: {}, storage: {},
    tab: { id: 1, url: "http://localhost:3000/", status: "complete" },
    tell: (message) => new Promise((resolve) => {
      let waits = false;
      for (const l of [...listeners]) if (l(message, { id: ID }, resolve) === true) waits = true;
      // Some listeners say they will answer and never do.
      if (!waits) resolve(undefined); else setTimeout(resolve, 1500, undefined);
    }),
    event: (e) => m.tell({ type: "APP_EVENT", ...e }),
  };
  const answer = async (table: any, method: string, params: any) => {
    if (!(method in table)) return {};
    const a = table[method];
    return structuredClone(await (typeof a === "function" ? a(params) : a));
  };
  const send = async (message: any) => {
    if (message?.type !== "APP") return m.messages[message?.type]?.(message);
    try {
      const data = message.method === "companion.rpc" ? await answer(m.rpc, message.params.method, message.params.params) : await answer(m.app, message.method, message.params);
      return { ok: true, data };
    } catch (e) { return { ok: false, error: (e as Error).message }; }
  };
  const area = {
    get(keys: any, cb?: (v: any) => void) {
      const list = keys == null ? Object.keys(m.storage) : typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
      const out = Object.fromEntries(list.filter((k: string) => k in m.storage).map((k: string) => [k, structuredClone(m.storage[k])]));
      cb?.(out);
      return Promise.resolve(out);
    },
    set(v: object, cb?: () => void) { Object.assign(m.storage, v); cb?.(); return Promise.resolve(); },
    remove(k: string | string[], cb?: () => void) { for (const x of [k].flat()) delete m.storage[x]; cb?.(); return Promise.resolve(); },
  };
  const tabs = () => (m.tab ? [m.tab] : []);
  const fake = {
    runtime: {
      id: ID, lastError: undefined as unknown,
      // Real files are beside this page. Everything else gets an address that matches nothing.
      getURL: (p: string) => (p === "before.html" ? new URL("before.html", location.href).href : `chrome-extension://${ID}/${p}`),
      getManifest: () => ({ version: "0.1.0", name: "Chromo Design" }),
      sendMessage(message: any, cb?: (r: any) => void) { const p = send(message); if (cb) void p.then(cb); return p; },
      onMessage: { addListener: (l: any) => listeners.add(l), removeListener: (l: any) => listeners.delete(l) },
      connect: () => ({ onDisconnect: event(), onMessage: event(), disconnect() {}, postMessage() {} }),
      openOptionsPage() {},
    },
    storage: { local: area, sync: area, session: area, onChanged: event() },
    tabs: {
      query: (_q: object, cb?: (t: any[]) => void) => { cb?.(tabs()); return Promise.resolve(tabs()); },
      get: () => Promise.resolve(m.tab), getCurrent: () => Promise.resolve(m.tab),
      create: () => Promise.resolve(m.tab), update: () => Promise.resolve(m.tab),
      sendMessage: () => Promise.resolve(undefined),
      captureVisibleTab: () => Promise.resolve(""),
      onActivated: event(), onUpdated: event(),
    },
  };
  Object.defineProperty(window, "chrome", { value: fake, configurable: true, writable: true });
  return m;
}
const ID = "abcdefghijklmnopabcdefghijklmnop";
