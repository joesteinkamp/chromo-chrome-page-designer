import type { CanvasNode } from "../../companion/src/canvas-model";
import { ellipsePath, rectPath, transformPath } from "./import";

const px = (v: unknown) => parseFloat(String(v ?? "")) || 0;
/** A shape as path data in its parent group's coordinates. */
export function outline(n: CanvasNode): string | null {
  const x = n.x ?? 0, y = n.y ?? 0, w = n.width ?? 100, h = n.height ?? 100;
  switch (n.type) {
    case "rect": case "frame": case "image": return rectPath(x, y, w, h, Math.min(px(n.style?.borderRadius), w / 2, h / 2));
    case "ellipse": return ellipsePath(x + w / 2, y + h / 2, w / 2, h / 2);
    case "path": { if (!n.d) return null; const v = (n.viewBox ?? `0 0 ${w} ${h}`).split(/[\s,]+/).map(Number); const a = w / v[2], d = h / v[3]; return transformPath(n.d, { a, b: 0, c: 0, d, e: x - v[0] * a, f: y - v[1] * d }); }
    case "group": return (n.children ?? []).map(outline).filter(Boolean).map((p) => transformPath(p!, { a: 1, b: 0, c: 0, d: 1, e: x, f: y })).join("") || null;
    default: return null;
  }
}
export const fillOf = (n: CanvasNode): string => { const s = n.style ?? {}; return String((n.type === "path" ? s.fill : s.background) ?? s.fill ?? "#c4c4c4"); };

const UNSAFE = /url\((?!\s*["']?(data:image\/|#))|expression|javascript:|image-set\(/i;
const DROP = new Set(["position", "top", "left", "right", "bottom", "inset", "zIndex", "pointerEvents", "content", "behavior", "fillRule"]);
/** Canvas files come from other people, so styles may not load addresses or escape their box. */
export function safeStyle(style: CanvasNode["style"]): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(style ?? {})) {
    if (DROP.has(k) || !/^[a-zA-Z]+$/.test(k) || (typeof v === "string" && UNSAFE.test(v))) continue;
    out[k] = v;
  }
  return out;
}
export const isAuto = (n: CanvasNode | null | undefined) => /^(inline-)?(flex|grid)$/.test(String(n?.style?.display ?? ""));
