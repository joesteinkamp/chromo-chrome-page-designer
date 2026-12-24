/** Where things are on screen, and pictures of them. */
import { get, setView, type View } from "./store";

export interface Box { x: number; y: number; w: number; h: number }
export const stage: { el: HTMLElement | null } = { el: null };

export const elOf = (id: string) => stage.el?.querySelector<HTMLElement>(`[data-node="${CSS.escape(id)}"]`) ?? null;
export function toWorld(cx: number, cy: number, v: View = get().view) { const r = stage.el!.getBoundingClientRect(); return { x: (cx - r.left - v.x) / v.z, y: (cy - r.top - v.y) / v.z }; }
export function boxOf(id: string): Box | null {
  const el = elOf(id);
  if (!el) return null;
  const r = el.getBoundingClientRect(), p = toWorld(r.left, r.top), z = get().view.z;
  return { x: p.x, y: p.y, w: r.width / z, h: r.height / z };
}
export function union(boxes: Array<Box | null>): Box | null {
  const b = boxes.filter((x): x is Box => !!x);
  if (!b.length) return null;
  const x = Math.min(...b.map((i) => i.x)), y = Math.min(...b.map((i) => i.y));
  return { x, y, w: Math.max(...b.map((i) => i.x + i.w)) - x, h: Math.max(...b.map((i) => i.y + i.h)) - y };
}
export function onScreen(id: string): boolean {
  const el = elOf(id), s = stage.el?.getBoundingClientRect();
  if (!el || !s) return false;
  const r = el.getBoundingClientRect();
  return r.right > s.left && r.left < s.right && r.bottom > s.top && r.top < s.bottom;
}
export function viewFor(b: Box, pad = 60, max = 1): View {
  const r = stage.el!.getBoundingClientRect();
  const z = Math.min(max, Math.max(0.03, Math.min((r.width - pad * 2) / Math.max(b.w, 1), (r.height - pad * 2) / Math.max(b.h, 1))));
  return { z, x: (r.width - b.w * z) / 2 - b.x * z, y: (r.height - b.h * z) / 2 - b.y * z };
}
export function zoomAt(cx: number, cy: number, z: number): void {
  const v = get().view, r = stage.el!.getBoundingClientRect(), n = Math.min(8, Math.max(0.02, z)), k = n / v.z;
  setView({ z: n, x: cx - r.left - (cx - r.left - v.x) * k, y: cy - r.top - (cy - r.top - v.y) * k });
}
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

async function shoot(r: { left: number; top: number; width: number; height: number }): Promise<string> {
  const tab = await chrome.tabs.getCurrent();
  const url = await chrome.tabs.captureVisibleTab(tab!.windowId, { format: "png" });
  const img = await createImageBitmap(await (await fetch(url)).blob());
  const k = img.width / innerWidth;
  const c = new OffscreenCanvas(Math.max(1, Math.round(r.width * k)), Math.max(1, Math.round(r.height * k)));
  c.getContext("2d")!.drawImage(img, -Math.round(r.left * k), -Math.round(r.top * k));
  const blob = await c.convertToBlob({ type: "image/png" });
  return new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result as string); f.readAsDataURL(blob); });
}

/** A picture of one design, with the editor's own marks hidden. */
export async function pictureOf(id: string): Promise<string | null> {
  const b = boxOf(id);
  if (!b) return null;
  const old = get().view;
  document.body.classList.add("cv-shoot");
  setView(viewFor(b, 10, 1));
  try { await frame(); return await shoot(elOf(id)!.getBoundingClientRect()); }
  finally { setView(old); document.body.classList.remove("cv-shoot"); }
}

/** A picture of one element from a page snapshot, already masked by the page. */
export async function pictureOfElement(html: string, width: number, pdId: number): Promise<{ url: string; w: number; h: number }> {
  const cover = document.createElement("div");
  cover.style.cssText = "position:fixed;inset:0;z-index:99999;background:#fff;overflow:hidden";
  const f = document.createElement("iframe");
  f.setAttribute("sandbox", "allow-same-origin");
  f.style.cssText = `border:0;width:${width}px;height:20000px;transform-origin:0 0;position:absolute;left:0;top:0`;
  cover.append(f); document.body.append(cover);
  try {
    await new Promise<void>((r) => { f.onload = () => r(); f.srcdoc = html; });
    const find = (root: Document | ShadowRoot): Element | null => { const e = root.querySelector(`[data-pd-id="${pdId}"]`); if (e) return e; for (const h of root.querySelectorAll("*")) if (h.shadowRoot) { const x = find(h.shadowRoot); if (x) return x; } return null; };
    const el = find(f.contentDocument!);
    if (!el) throw new Error("That element is no longer in the picture. Refresh the page.");
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) throw new Error("That element has no size.");
    const k = Math.min(1, innerWidth / r.width, innerHeight / r.height);
    f.style.transform = `scale(${k}) translate(${-r.left}px, ${-r.top}px)`;
    await frame();
    return { url: await shoot({ left: 0, top: 0, width: r.width * k, height: r.height * k }), w: Math.round(r.width), h: Math.round(r.height) };
  } finally { cover.remove(); }
}
