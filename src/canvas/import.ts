/** Bring SVG and .pen designs in as canvas nodes. */
import { newId, type CanvasNode, type Style } from "../../companion/src/canvas-model";

const num = (v: unknown, d = 0) => { const n = typeof v === "number" ? v : parseFloat(String(v ?? "")); return Number.isFinite(n) ? n : d; };

// --- SVG ---

const SHAPES = "path,rect,circle,ellipse,line,polyline,polygon,text";
/** Every shape becomes one path in the drawing's own coordinates. */
export function importSvg(text: string, x: number, y: number): CanvasNode {
  const doc = new DOMParser().parseFromString(text, "image/svg+xml");
  const svg = doc.documentElement as unknown as SVGSVGElement;
  if (svg.localName !== "svg" || doc.querySelector("parsererror")) throw new Error("That is not an SVG drawing.");
  const vb = (svg.getAttribute("viewBox") ?? `0 0 ${num(svg.getAttribute("width"), 100)} ${num(svg.getAttribute("height"), 100)}`).trim().split(/[\s,]+/).map(Number);
  if (vb.length !== 4 || vb.some((v) => !Number.isFinite(v)) || !vb[2] || !vb[3]) throw new Error("That SVG has no usable size.");
  const width = num(svg.getAttribute("width")) && !/%/.test(svg.getAttribute("width")!) ? num(svg.getAttribute("width")) : vb[2];
  const height = (width * vb[3]) / vb[2];
  // Attached off screen so the browser resolves CSS and nested transforms.
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;left:-99999px;top:0;visibility:hidden";
  const live = document.importNode(svg, true);
  live.querySelectorAll("script,foreignObject,image,use,style,animate,set").forEach((n) => { if (n.localName !== "style") n.remove(); });
  const root = box.attachShadow({ mode: "closed" });
  root.append(live); document.body.append(box);
  try {
    const children: CanvasNode[] = [];
    live.querySelectorAll<SVGGraphicsElement>(SHAPES).forEach((el) => {
      if (el.closest("defs,clipPath,mask,symbol,marker,pattern")) return;
      const cs = getComputedStyle(el);
      if (cs.display === "none") return;
      const m = el.getCTM(), base = live.getCTM();
      const t = base && m ? base.inverse().multiply(m) : new DOMMatrix();
      if (el.localName === "text") {
        const b = el.getBBox();
        const k = width / vb[2];
        children.push({ id: newId("t"), type: "text", text: el.textContent?.trim() ?? "", x: (t.a * b.x + t.e - vb[0]) * k, y: (t.d * b.y + t.f - vb[1]) * k, style: { fontSize: `${num(cs.fontSize, 16) * Math.abs(t.a) * k}px`, fontWeight: cs.fontWeight, color: solid(cs.fill) ?? "#000", whiteSpace: "nowrap" } });
        return;
      }
      const d = pathOf(el);
      if (!d) return;
      const style: Style = { fill: solid(cs.fill) ?? "none" };
      const stroke = solid(cs.stroke);
      if (stroke) { style.stroke = stroke; style.strokeWidth = num(cs.strokeWidth, 1) * Math.sqrt(Math.abs(t.a * t.d - t.b * t.c)); }
      if (cs.fillRule === "evenodd") style.fillRule = "evenodd";
      if (num(cs.opacity, 1) < 1) style.opacity = num(cs.opacity, 1);
      // A box that fits the shape, so each part can be clicked on its own.
      const moved = transformPath(d, t), probe = document.createElementNS("http://www.w3.org/2000/svg", "path");
      probe.setAttribute("d", moved); live.append(probe);
      const b = probe.getBBox(), k = width / vb[2], w = Math.max(b.width, 0.01), h = Math.max(b.height, 0.01);
      probe.remove();
      const r = (v: number) => Math.round(v * 1000) / 1000;
      children.push({ id: newId("p"), type: "path", x: r((b.x - vb[0]) * k), y: r((b.y - vb[1]) * k), width: r(w * k), height: r(h * k), viewBox: [b.x, b.y, w, h].map(r).join(" "), d: moved, style });
    });
    if (!children.length) throw new Error("That SVG has no shapes to import.");
    return { id: newId("svg"), type: "group", name: svg.getAttribute("aria-label") ?? "Drawing", x, y, width, height, children };
  } finally { box.remove(); }
}
const solid = (v: string) => (!v || v === "none" ? null : v.startsWith("url(") ? "#888888" : v);

export function pathOf(el: Element): string | null {
  const n = (k: string) => num(el.getAttribute(k));
  switch (el.localName) {
    case "path": return el.getAttribute("d");
    case "rect": return rectPath(n("x"), n("y"), n("width"), n("height"), Math.min(n("rx") || n("ry"), n("width") / 2, n("height") / 2));
    case "circle": return ellipsePath(n("cx"), n("cy"), n("r"), n("r"));
    case "ellipse": return ellipsePath(n("cx"), n("cy"), n("rx"), n("ry"));
    case "line": return `M${n("x1")} ${n("y1")}L${n("x2")} ${n("y2")}`;
    default: { const p = (el.getAttribute("points") ?? "").trim().split(/[\s,]+/).map(Number); if (p.length < 4) return null; let d = `M${p[0]} ${p[1]}`; for (let i = 2; i + 1 < p.length; i += 2) d += `L${p[i]} ${p[i + 1]}`; return d + (el.localName === "polygon" ? "Z" : ""); }
  }
}
export const rectPath = (x: number, y: number, w: number, h: number, r = 0) => r > 0
  ? `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`
  : `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
export const ellipsePath = (cx: number, cy: number, rx: number, ry: number) => `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;

type Seg = { c: string; a: number[] };
function parsePath(d: string): Seg[] {
  const COUNT: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
  const out: Seg[] = [];
  for (const [, c, rest] of d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
    const nums: number[] = [];
    if (/a/i.test(c)) { // arc flags may be written without separators
      const re = /\s*,?\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/iy;
      let i = 0;
      while (i < rest.length) {
        if (nums.length % 7 === 3 || nums.length % 7 === 4) { const m = /[\s,]*([01])/y; m.lastIndex = i; const r = m.exec(rest); if (!r) break; nums.push(+r[1]); i = m.lastIndex; }
        else { re.lastIndex = i; const r = re.exec(rest); if (!r) break; nums.push(+r[1]); i = re.lastIndex; }
      }
    } else for (const m of rest.matchAll(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi)) nums.push(+m[0]);
    const n = COUNT[c.toUpperCase()];
    if (!n) { out.push({ c, a: [] }); continue; }
    for (let i = 0; i + n <= nums.length; i += n) out.push({ c: i && c === "M" ? "L" : i && c === "m" ? "l" : c, a: nums.slice(i, i + n) });
  }
  return out;
}
const r2 = (n: number) => Math.round(n * 1000) / 1000;
/** Apply a matrix to path data. Arcs become curves so any skew stays exact enough. */
export function transformPath(d: string, m: { a: number; b: number; c: number; d: number; e: number; f: number }): string {
  if (m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1 && m.e === 0 && m.f === 0) return d;
  const P = (x: number, y: number) => `${r2(m.a * x + m.c * y + m.e)} ${r2(m.b * x + m.d * y + m.f)}`;
  let x = 0, y = 0, sx = 0, sy = 0, out = "";
  // S and T depend on the segment before, which survives a linear transform.
  for (const { c, a } of parsePath(d)) {
    const rel = c === c.toLowerCase(), C = c.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === "Z") { out += "Z"; x = sx; y = sy; continue; }
    if (C === "H" || C === "V") { if (C === "H") x = ox + a[0]; else y = oy + a[0]; out += `L${P(x, y)}`; continue; }
    if (C === "A") { const nx = ox + a[5], ny = oy + a[6]; for (const q of arcToCurves(x, y, a[0], a[1], a[2], a[3], a[4], nx, ny)) out += `C${P(q[0], q[1])} ${P(q[2], q[3])} ${P(q[4], q[5])}`; x = nx; y = ny; continue; }
    const pts: string[] = [];
    for (let i = 0; i < a.length; i += 2) pts.push(P(ox + a[i], oy + a[i + 1]));
    out += C + pts.join(" ");
    x = ox + a[a.length - 2]; y = oy + a[a.length - 1];
    if (C === "M") { sx = x; sy = y; }
  }
  return out;
}
function arcToCurves(x1: number, y1: number, rx: number, ry: number, deg: number, large: number, sweep: number, x2: number, y2: number): number[][] {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return [[x1, y1, x2, y2, x2, y2]];
  const f = (deg * Math.PI) / 180, cos = Math.cos(f), sin = Math.sin(f);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, px = cos * dx + sin * dy, py = -sin * dx + cos * dy;
  const l = (px / rx) ** 2 + (py / ry) ** 2;
  if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
  const s = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px) / (rx * rx * py * py + ry * ry * px * px)));
  const qx = (s * rx * py) / ry, qy = (-s * ry * px) / rx, cx = cos * qx - sin * qy + (x1 + x2) / 2, cy = sin * qx + cos * qy + (y1 + y2) / 2;
  const a0 = Math.atan2((py - qy) / ry, (px - qx) / rx);
  let da = Math.atan2((-py - qy) / ry, (-px - qx) / rx) - a0;
  if (sweep && da < 0) da += 2 * Math.PI; if (!sweep && da > 0) da -= 2 * Math.PI;
  const n = Math.ceil(Math.abs(da) / (Math.PI / 2) - 1e-9), t = da / n, k = (4 / 3) * Math.tan(t / 4);
  const at = (u: number, v: number) => [cx + cos * rx * u - sin * ry * v, cy + sin * rx * u + cos * ry * v];
  return Array.from({ length: n }, (_, i) => {
    const a = a0 + i * t, b = a + t;
    return [...at(Math.cos(a) - k * Math.sin(a), Math.sin(a) + k * Math.cos(a)), ...at(Math.cos(b) + k * Math.sin(b), Math.sin(b) - k * Math.cos(b)), ...at(Math.cos(b), Math.sin(b))];
  });
}

// --- .pen ---

const JUSTIFY: Record<string, string> = { start: "flex-start", center: "center", end: "flex-end", space_between: "space-between", space_around: "space-around" };

/** Pages and their designs from a pen.dev file. Variables become var(--name). */
export function importPen(text: string, x: number, y: number): { nodes: CanvasNode[]; skipped: string[] } {
  let doc: any;
  try { doc = JSON.parse(stripComments(text)); } catch { throw new Error("That .pen file could not be read."); }
  if (!Array.isArray(doc?.children)) throw new Error("That is not a .pen design.");
  const skipped = new Set<string>();
  const byId = new Map<string, any>();
  const index = (n: any) => { if (n?.id) byId.set(n.id, n); n?.children?.forEach(index); };
  doc.children.forEach(index);

  const ref = (v: any) => (typeof v === "string" && v.startsWith("$") ? `var(--${v.slice(1).replace(/[^\w-]+/g, "-")})` : v);
  const px = (v: any) => { const r = ref(v); return typeof r === "number" ? `${r}px` : r; };
  const paint = (f: any): string | undefined => {
    const list = (Array.isArray(f) ? f : f === undefined ? [] : [f]).filter((v) => v && v.enabled !== false);
    const v = list[list.length - 1];
    if (!v) return undefined;
    if (typeof v === "string") return ref(v);
    if (v.type === "color") return ref(v.color);
    if (v.type === "gradient" && v.colors?.length) {
      const stops = v.colors.map((c: any) => `${ref(c.color)}${typeof c.position === "number" ? ` ${c.position * 100}%` : ""}`).join(", ");
      return v.gradientType === "radial" ? `radial-gradient(${stops})` : v.gradientType === "angular" ? `conic-gradient(${stops})` : `linear-gradient(${-num(v.rotation)}deg, ${stops})`;
    }
    skipped.add(`${v.type} fills`);
    return undefined;
  };
  const size = (style: Style, node: CanvasNode, n: any, inLayout: boolean, parentRow: boolean) => {
    for (const k of ["width", "height"] as const) {
      const v = n[k];
      if (typeof v === "number") node[k] = v;
      else if (typeof v === "string") {
        const back = num(v.match(/\(([\d.]+)\)/)?.[1], NaN);
        if (v.startsWith("fill_container") && inLayout) { if ((k === "width") === parentRow) { style.flexGrow = 1; style.flexBasis = "0"; style.minWidth = "0"; } else style.alignSelf = "stretch"; }
        else if (Number.isFinite(back)) node[k] = back;
      }
    }
  };
  const convert = (src: any, inLayout: boolean, parentRow: boolean, depth = 0): CanvasNode | null => {
    if (!src || src.enabled === false || depth > 50) return null;
    let n = src;
    if (n.type === "ref") {
      const target = byId.get(n.ref);
      if (!target) { skipped.add("components from other files"); return null; }
      const { type: _t, ref: _r, descendants, id, ...over } = n;
      n = { ...structuredClone(target), ...over, id };
      const patch = (c: any, at: string) => c.children?.forEach((k: any, i: number) => { const p = at ? `${at}/${k.id}` : k.id; const o = descendants?.[p]; if (o) c.children[i] = o.type ? o : { ...k, ...o }; patch(c.children[i], p); });
      patch(n, "");
    }
    const style: Style = {};
    const out: CanvasNode = { id: newId("pen"), type: "rect", name: n.name, context: n.context, style };
    if (!inLayout || n.layoutPosition === "absolute") { out.x = num(n.x); out.y = num(n.y); }
    size(style, out, n, inLayout, parentRow);
    if (n.opacity !== undefined) style.opacity = ref(n.opacity);
    if (typeof n.rotation === "number" && n.rotation) { style.transform = `rotate(${-n.rotation}deg)`; style.transformOrigin = "0 0"; }
    if (n.cornerRadius !== undefined) style.borderRadius = Array.isArray(n.cornerRadius) ? n.cornerRadius.map(px).join(" ") : px(n.cornerRadius);
    const stroke = paint(n.stroke);
    if (stroke && n.strokeWidth && n.type !== "path") {
      if (typeof n.strokeWidth === "object") for (const [s, w] of Object.entries(n.strokeWidth)) style[`border${s[0].toUpperCase()}${s.slice(1)}`] = `${px(w)} solid ${stroke}`;
      else style.border = `${px(n.strokeWidth)} solid ${stroke}`;
    }
    for (const e of [n.effect ?? []].flat()) {
      if (e.enabled === false) continue;
      if (e.type === "shadow") style.boxShadow = `${e.shadowType === "inner" ? "inset " : ""}${px(e.offset?.x ?? 0)} ${px(e.offset?.y ?? 0)} ${px(e.blur ?? 0)} ${ref(e.color ?? "#000")}`;
      else if (e.type === "blur") style.filter = `blur(${px(e.radius ?? 0)})`;
      else if (e.type === "background_blur") style.backdropFilter = `blur(${px(e.radius ?? 0)})`;
      else skipped.add(`${e.type} effects`);
    }
    const fill = paint(n.fill);
    switch (n.type) {
      case "frame": case "variants": case "group": {
        out.type = n.type;
        if (n.type !== "group" && n.layout !== "none") {
          const row = n.layout !== "vertical";
          Object.assign(style, { display: "flex", flexDirection: row ? "row" : "column", justifyContent: JUSTIFY[n.justifyContent] ?? "flex-start", alignItems: JUSTIFY[n.alignItems] ?? "flex-start" });
          if (n.gap !== undefined) style.gap = px(n.gap);
          if (n.padding !== undefined) style.padding = Array.isArray(n.padding) ? n.padding.map(px).join(" ") : px(n.padding);
        }
        if (n.clip === true) style.overflow = "hidden";
        if (fill) style.background = fill;
        const flow = style.display === "flex";
        out.children = (n.children ?? []).map((c: any) => convert(c, flow, style.flexDirection === "row", depth + 1)).filter(Boolean) as CanvasNode[];
        if (n.type === "group") { out.width ??= Math.max(1, ...out.children.map((c) => num(c.x) + num(c.width, 100))); out.height ??= Math.max(1, ...out.children.map((c) => num(c.y) + num(c.height, 24))); }
        if (n.type !== "variants" && !depth) out.status = "idea";
        if (n.reusable) out.reusable = true;
        return out;
      }
      case "ellipse": out.type = "ellipse"; if (fill) style.background = fill; return out;
      case "text":
        out.type = "text"; out.text = String(ref(n.content ?? ""));
        style.color = fill && !fill.includes("gradient") ? fill : "#000"; style.fontSize = px(n.fontSize ?? 14);
        if (n.fontFamily) style.fontFamily = ref(n.fontFamily);
        if (n.fontWeight) style.fontWeight = ref(n.fontWeight);
        if (n.fontStyle) style.fontStyle = ref(n.fontStyle);
        if (n.letterSpacing) style.letterSpacing = px(n.letterSpacing);
        if (n.lineHeight) style.lineHeight = ref(n.lineHeight);
        if (n.textAlign) style.textAlign = n.textAlign;
        if (!n.textGrowth || n.textGrowth === "auto") { delete out.width; delete out.height; style.whiteSpace = "pre"; }
        return out;
      case "path":
        out.type = "path"; out.d = n.geometry ?? ""; if (Array.isArray(n.viewBox)) out.viewBox = n.viewBox.join(" ");
        style.fill = fill && !fill.includes("gradient") ? fill : "none";
        if (stroke && typeof n.strokeWidth === "number") { style.stroke = stroke; style.strokeWidth = n.strokeWidth; }
        if (n.fillRule === "evenodd") style.fillRule = "evenodd";
        return out;
      case "polygon": {
        const c = Math.max(3, num(n.polygonCount, 3));
        out.type = "path"; out.viewBox = "0 0 100 100";
        out.d = Array.from({ length: c }, (_, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / c; return `${i ? "L" : "M"}${r2(50 + 50 * Math.cos(a))} ${r2(50 + 50 * Math.sin(a))}`; }).join("") + "Z";
        style.fill = fill ?? "none"; return out;
      }
      case "note": out.type = "note"; out.text = n.content ?? ""; return out;
      case "icon": out.type = "icon"; out.icon = String(ref(n.icon ?? "")); if (fill) style.color = fill; return out;
      case "rectangle": if (fill) style.background = fill; return out;
      default: skipped.add(`${n.type} objects`); return null;
    }
  };
  const nodes: CanvasNode[] = [];
  let left = x;
  for (const page of doc.children) {
    for (const c of page.type === "page" ? page.children ?? [] : [page]) {
      const n = convert(c, false, true);
      if (!n) continue;
      if (page.type === "page") { n.x = left + num(n.x); n.y = y + num(n.y); } else { n.x = x + num(n.x); n.y = y + num(n.y); }
      nodes.push(n);
    }
    left = Math.max(left, ...nodes.map((n) => num(n.x) + num(n.width, 400))) + 200;
  }
  if (!nodes.length) throw new Error("That .pen file has nothing to import.");
  return { nodes, skipped: [...skipped] };
}

/** .pen files may hold comments. Strings are left alone. */
function stripComments(s: string): string {
  return s.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m[0] === '"' ? m : ""));
}
