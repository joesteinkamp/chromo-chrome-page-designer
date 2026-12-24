/** Hold B to lay the Before page over this one. */
import { app, type BeforeInfo } from "../shared/app";

let info: BeforeInfo = { status: "off" };
let held = false;
let cover: HTMLElement | null = null;

export function setBeforeInfo(next: BeforeInfo): void {
  info = next;
  if (next.status === "off") { hide(); return; }
  listen();
  // Became ready while the key is still down.
  if (held) void show();
}

let listening = false;
function listen() {
  if (listening) return;
  listening = true;
  window.addEventListener("keydown", (e) => {
    if (info.status === "off" || e.code !== "KeyB" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || typing(e)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) void holdBefore(true);
  }, true);
  window.addEventListener("keyup", (e) => { if (e.code === "KeyB" && held) { e.preventDefault(); e.stopImmediatePropagation(); void holdBefore(false); } }, true);
  window.addEventListener("blur", () => void holdBefore(false));
}
function typing(e: Event): boolean {
  const t = e.composedPath()[0] as HTMLElement;
  return !!t?.closest?.("input, textarea, select, [role=textbox]") || !!t?.isContentEditable;
}

export async function holdBefore(on: boolean): Promise<void> {
  if (held === on) return;
  held = on;
  if (on) await show(); else hide();
}

async function show(): Promise<void> {
  const r = await app("before.show", { on: true, x: window.scrollX, y: window.scrollY } as any).catch(() => ({ status: "off" }) as BeforeInfo);
  info = r;
  if (!held || r.status === "off") return;
  cover?.remove();
  const box = document.createElement("div");
  box.className = "__pd-before";
  box.style.cssText = "all:initial!important;position:fixed!important;inset:0!important;z-index:2147483646!important;pointer-events:none!important;";
  const root = box.attachShadow({ mode: "closed" });
  if (r.status === "ready") {
    const f = document.createElement("iframe");
    f.src = chrome.runtime.getURL("before.html");
    f.style.cssText = "border:0;width:100%;height:100%;display:block;background:transparent;color-scheme:normal";
    root.append(f);
  }
  const tag = document.createElement("div");
  tag.textContent = r.status === "ready" ? "Before" : r.status === "updating" ? "Updating Before…" : r.error ?? "No Before for this page";
  tag.style.cssText = "position:absolute;top:12px;left:50%;transform:translateX(-50%);padding:6px 12px;border-radius:var(--__pd-radius);background:var(--__pd-bg-popover);color:var(--__pd-text);font:500 12px var(--__pd-font);box-shadow:var(--__pd-shadow);max-width:80vw";
  root.append(tag);
  document.documentElement.append(box);
  cover = box;
}
function hide(): void {
  cover?.remove();
  cover = null;
  app("before.show", { on: false }).catch(() => {});
}
