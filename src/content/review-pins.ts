/** Review comments drawn over a page, and the tool that adds them. */
import type { CommentAnchor } from "../../companion/src/comments-model";
import { app } from "../shared/app";
import { fingerprint, locate } from "../shared/fingerprint";
import { generateSelector } from "../shared/selector";

interface Pin { id: string; number: number; anchor: CommentAnchor; resolved: boolean }
let pins: Pin[] = [];
let spots = new Map<string, Element | null>();
let host: HTMLElement | null = null;
let root: ShadowRoot;
let layer: HTMLElement;
let version: string | undefined;

const CSS = `:host{all:initial}*{box-sizing:border-box;font:13px/1.4 system-ui,sans-serif}
.pin{position:fixed;width:26px;height:26px;margin:-26px 0 0 -2px;border:2px solid #fff;border-radius:13px 13px 13px 2px;background:#4f9eff;color:#fff;font-weight:600;font-size:12px;display:grid;place-items:center;cursor:pointer;pointer-events:auto;box-shadow:0 2px 8px #0005;padding:0}
.pin.done{background:#34c759}.pin.hot{outline:3px solid #4f9eff66}
.shade{position:fixed;inset:0;cursor:crosshair;pointer-events:auto}
.box{position:fixed;border:2px solid #4f9eff;background:#4f9eff22;pointer-events:none}
form{position:fixed;width:280px;background:#1e1e1e;color:#eee;border-radius:8px;padding:10px;pointer-events:auto;box-shadow:0 8px 24px #0008}
textarea{width:100%;height:72px;background:#2c2c2c;color:#eee;border:1px solid #3e3e3e;border-radius:6px;padding:8px;resize:vertical}
.row{display:flex;justify-content:flex-end;gap:8px;margin-top:8px}button.b{border:0;border-radius:6px;padding:6px 12px;background:#363636;color:#eee;cursor:pointer}button.go{background:#4f9eff;color:#fff}
.err{color:#ff8a80;margin-top:6px}`;

function mount() {
  if (host?.isConnected) return;
  host = document.createElement("div");
  host.className = "__pd-pins";
  host.style.cssText = "position:fixed!important;inset:0!important;z-index:2147483645!important;pointer-events:none!important";
  root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style"); style.textContent = CSS;
  layer = document.createElement("div");
  root.append(style, layer);
  document.documentElement.append(host);
  addEventListener("scroll", queue, true); addEventListener("resize", queue);
  new MutationObserver((l) => { if (l.some((m) => !host!.contains(m.target))) { stale = true; queue(); } }).observe(document.body, { childList: true, subtree: true });
}
let stale = false, queued = false;
function queue() { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; draw(); }); }

function draw(hot?: string) {
  if (!host) return;
  if (stale) { stale = false; for (const p of pins) if (!spots.get(p.id)?.isConnected) spots.set(p.id, locate(document, p.anchor)); }
  layer.replaceChildren(...pins.flatMap((p) => {
    const el = spots.get(p.id);
    if (!el) return [];
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return [];
    const b = document.createElement("button");
    b.className = `pin${p.resolved ? " done" : ""}${hot === p.id ? " hot" : ""}`;
    b.textContent = String(p.number);
    b.style.left = `${r.left + r.width * p.anchor.offset.x}px`; b.style.top = `${r.top + r.height * p.anchor.offset.y}px`;
    b.onclick = () => { draw(p.id); void app("comments.openPin", { thread: p.id }).catch(() => {}); };
    return [b];
  }));
}

function place() {
  mount();
  const shade = document.createElement("div"); shade.className = "shade";
  const box = document.createElement("div"); box.className = "box";
  const under = (e: MouseEvent) => { host!.style.display = "none"; const el = document.elementFromPoint(e.clientX, e.clientY); host!.style.display = ""; return el; };
  const end = () => { shade.remove(); box.remove(); removeEventListener("keydown", esc, true); };
  const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopImmediatePropagation(); end(); } };
  shade.onmousemove = (e) => { const r = under(e)?.getBoundingClientRect(); if (r) box.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`; };
  shade.onclick = (e) => { const el = under(e); end(); if (el) compose(el, e.clientX, e.clientY); };
  addEventListener("keydown", esc, true);
  root.append(shade, box);
}

export function anchorAt(el: Element, x: number, y: number): CommentAnchor {
  const r = el.getBoundingClientRect();
  const part = (v: number, from: number, size: number) => (size ? Math.min(1, Math.max(0, (v - from) / size)) : 0.5);
  return {
    path: location.pathname, viewport: { width: innerWidth, height: innerHeight }, version,
    selector: generateSelector(el), offset: { x: part(x, r.left, r.width), y: part(y, r.top, r.height) }, fingerprint: fingerprint(el),
  };
}

function compose(el: Element, x: number, y: number) {
  const anchor = anchorAt(el, x, y);
  const form = document.createElement("form");
  form.style.left = `${Math.max(8, Math.min(x, innerWidth - 292))}px`; form.style.top = `${Math.max(8, Math.min(y + 8, innerHeight - 170))}px`;
  const t = document.createElement("textarea"); t.placeholder = "Write a comment"; t.setAttribute("aria-label", "Comment");
  const row = document.createElement("div"); row.className = "row";
  const no = Object.assign(document.createElement("button"), { type: "button", className: "b", textContent: "Cancel" });
  const go = Object.assign(document.createElement("button"), { type: "submit", className: "b go", textContent: "Comment" });
  const err = document.createElement("div"); err.className = "err";
  row.append(no, go); form.append(t, row, err);
  no.onclick = () => form.remove();
  // Keep the page's and editor's shortcuts from seeing what is typed.
  form.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Escape") form.remove(); if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) form.requestSubmit(); };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!t.value.trim()) return;
    try { await app("comments.new", { text: t.value.trim(), anchor }); form.remove(); } catch (x) { err.textContent = (x as Error).message; }
  };
  root.append(form); t.focus();
}

export async function pinsCommand(m: any): Promise<unknown> {
  switch (m.cmd) {
    case "pins":
      pins = m.pins; version = m.version;
      if (pins.length) mount();
      spots = new Map(pins.map((p) => [p.id, locate(document, p.anchor)]));
      draw();
      return pins.filter((p) => !spots.get(p.id)).map((p) => p.id);
    case "pins-place": place(); return {};
    case "pins-reveal": {
      const el = spots.get(m.thread);
      if (!el) return { found: false };
      el.scrollIntoView({ block: "center" }); draw(m.thread);
      return { found: true };
    }
    // Read with the reviewer's own sign-in. Same site only.
    case "site-file": {
      const u = new URL(m.path, location.origin);
      if (u.origin !== location.origin) throw new Error("That file is on another site.");
      const r = await fetch(u, { credentials: "same-origin", cache: "no-store" });
      if (!r.ok) return null;
      if (new URL(r.url).origin !== location.origin) return null; // sent to a sign-in page
      const blob = await r.blob();
      if (blob.size > 8_000_000) throw new Error("That file is too large.");
      return m.image ? new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = rej; f.readAsDataURL(blob); }) : blob.text();
    }
    default: throw new Error(`Unknown command ${m.cmd}`);
  }
}
