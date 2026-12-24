import type { AppApi, AppEvent, AppMethod } from "../shared/app";

type Handler<M extends AppMethod> = (p: AppApi[M][0], sender: chrome.runtime.MessageSender) => Promise<AppApi[M][1]> | AppApi[M][1];
const handlers = new Map<string, { fn: Handler<any>; fromPages: boolean }>();

/** Calls our content scripts may make. Everything else is for extension pages only. */
export function handle<M extends AppMethod>(method: M, fn: Handler<M>, opts: { fromPages?: boolean } = {}): void {
  handlers.set(method, { fn, fromPages: opts.fromPages === true });
}

export function emit(e: AppEvent): void {
  chrome.runtime.sendMessage({ type: "APP_EVENT", ...e }).catch(() => {});
}

const own = chrome.runtime.getURL("");
chrome.runtime.onMessage.addListener((m: any, sender, reply) => {
  if (m?.type !== "APP") return;
  const h = handlers.get(m.method);
  if (!h) { reply({ ok: false, error: `Unknown call "${m.method}".` }); return; }
  // A page's renderer must never reach agents, tabs or other sites' data.
  const trusted = sender.id === chrome.runtime.id && (sender.url ?? "").startsWith(own);
  if (!trusted && !h.fromPages) { reply({ ok: false, error: "Not allowed from a web page." }); return; }
  Promise.resolve().then(() => h.fn(m.params ?? {}, sender)).then(
    (data) => reply({ ok: true, data: data === undefined ? {} : data }),
    (e) => reply({ ok: false, error: e?.message ?? String(e) }),
  );
  return true;
});
