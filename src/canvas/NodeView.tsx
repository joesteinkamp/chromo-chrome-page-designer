import { memo, useEffect, type CSSProperties, type ReactNode } from "react";
import { resolveInstance, type CanvasNode } from "../../companion/src/canvas-model";
import { ICONS } from "./icons";
import { Screen } from "./Screen";
import { fillOf, isAuto, outline, safeStyle } from "./shapes";
import { get, imageOf, pageUrl, use } from "./store";

function Picture({ src, style, id }: { src?: string; style: CSSProperties; id: string }) {
  const url = use((s) => (!src ? "" : /^data:image\//.test(src) ? src : s.images[src] ?? ""));
  useEffect(() => { if (src) void imageOf(src); }, [src]);
  return url ? <img data-node={id} src={url} alt="" draggable={false} style={{ objectFit: "cover", ...style }} /> : <div data-node={id} className="cv-missing" style={style}>Image</div>;
}

export const NodeView = memo(function NodeView({ n, flow }: { n: CanvasNode; flow: boolean }): ReactNode {
  if (n.hidden) return null;
  if (n.type === "page") return <Page n={n} />;
  const place: CSSProperties = flow ? { position: "relative", flexShrink: 0 } : { position: "absolute", left: n.x ?? 0, top: n.y ?? 0 };
  const style: CSSProperties = { boxSizing: "border-box", width: n.width, height: n.height, ...place, ...safeStyle(n.style) };
  const kids = (list: CanvasNode[] | undefined, auto: boolean) => list?.map((c) => <NodeView key={c.id} n={c} flow={auto} />);
  switch (n.type) {
    case "group": case "frame": case "section": case "variants": {
      if (n.type === "group" && n.boolean) return <Combined n={n} style={style} />;
      const [shape, ...rest] = n.mask ? n.children ?? [] : [];
      if (shape) { const d = outline(shape); return <div data-node={n.id} style={{ ...style, clipPath: d ? `path("${d.replace(/"/g, "")}")` : undefined }}>{kids(rest, false)}</div>; }
      return <div data-node={n.id} className={`cv-${n.type}`} style={style}>
        {!flow && n.type !== "group" && <Label n={n} />}
        {kids(n.children, isAuto(n))}
      </div>;
    }
    case "rect": return <div data-node={n.id} style={{ background: "#d4d4d8", ...style }} />;
    case "ellipse": return <div data-node={n.id} style={{ background: "#d4d4d8", ...style, borderRadius: "50%" }} />;
    case "text": return <div data-node={n.id} style={{ fontFamily: "system-ui, sans-serif", fontSize: 16, color: "#18181b", whiteSpace: "pre-wrap", ...style }}>{n.text || "\u200b"}</div>;
    case "note": return <div data-node={n.id} className="cv-note" style={{ minHeight: 60, ...style, width: n.width ?? 220 }}>{n.text || "Note for people and agents"}</div>;
    case "image": return <Picture id={n.id} src={n.src} style={style} />;
    case "icon": { const d = ICONS[n.icon ?? ""]; return <svg data-node={n.id} viewBox="0 0 24 24" style={{ color: "#18181b", ...style, width: n.width ?? 24, height: n.height ?? 24 }} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">{d ? <path d={d} /> : <><rect x="3" y="3" width="18" height="18" rx="3" strokeDasharray="3 3" /><title>{n.icon}</title></>}</svg>; }
    case "line": case "path": {
      const w = n.width ?? 100, h = n.height ?? (n.type === "line" ? 0 : 100);
      const s = safeStyle(n.style); const { fill, stroke, strokeWidth, ...rest } = s;
      const d = n.type === "line" ? n.d ?? `M0 0L${w} ${h}` : n.d ?? "";
      return <svg data-node={n.id} viewBox={n.viewBox ?? `0 0 ${Math.max(w, 1)} ${Math.max(h, 1)}`} preserveAspectRatio="none" style={{ ...style, ...rest, width: Math.max(w, 1), height: Math.max(h, 1), overflow: "visible", fill: undefined, stroke: undefined }}>
        <path d={d} style={{ fill: String(fill ?? "none"), stroke: String(stroke ?? (n.type === "line" || !fill ? "#18181b" : "none")), strokeWidth: strokeWidth ?? 2 }} fillRule={n.style?.fillRule === "evenodd" ? "evenodd" : undefined} strokeLinecap="round" strokeLinejoin="round" /></svg>;
    }
    case "instance": {
      const list = resolveInstance(get().doc, n);
      const root = get().doc && n.ref ? list : [];
      return <InstanceBox n={n} style={style} kids={root} />;
    }
    default: return null;
  }
}, (a, b) => a.n === b.n && a.flow === b.flow && a.n.type !== "instance");

function InstanceBox({ n, style, kids }: { n: CanvasNode; style: CSSProperties; kids: CanvasNode[] }) {
  // Re-render with the document: the source may have changed.
  const src = use((s) => { let f: CanvasNode | undefined; const w = (l: CanvasNode[]) => l.forEach((x) => { if (x.id === n.ref) f = x; if (x.children) w(x.children); }); w(s.doc.nodes); return f; });
  if (!src) return <div data-node={n.id} className="cv-missing" style={{ width: 120, height: 60, ...style }}>Missing component</div>;
  const own = safeStyle(src.style);
  return <div data-node={n.id} style={{ boxSizing: "border-box", width: src.width, height: src.height, ...own, ...Object.fromEntries(Object.entries(style).filter(([, v]) => v !== undefined)) }}>{kids.map((c) => <NodeView key={c.id} n={c} flow={isAuto(src)} />)}</div>;
}

function Label({ n }: { n: CanvasNode }) {
  return <div className="cv-label" data-label={n.id}>{n.name ?? { frame: "Frame", section: "Section", variants: "Variants" }[n.type as "frame"]}{n.status && n.type === "frame" ? <span className={`cv-status cv-status--${n.status}`}>{{ idea: "Idea", building: "Building", built: "Built" }[n.status]}</span> : null}{n.reusable ? <span className="cv-status">Reusable</span> : null}</div>;
}

/** Combined shapes stay editable: the children are kept and only drawn together. */
function Combined({ n, style }: { n: CanvasNode; style: CSSProperties }) {
  const paths = (n.children ?? []).map(outline).filter((d): d is string => !!d);
  const { fill: _f, background: _b, ...rest } = style as any;
  const fill = String(n.style?.background ?? n.style?.fill ?? (n.children?.[0] ? fillOf(n.children[0]) : "#c4c4c4"));
  const id = `b-${n.id.replace(/[^\w-]/g, "_")}`;
  const w = n.width ?? 100, h = n.height ?? 100;
  const all = { x: -w, y: -h, width: w * 3, height: h * 3 };
  return (
    <svg data-node={n.id} style={{ ...rest, overflow: "visible" }} viewBox={`0 0 ${w} ${h}`}>
      {n.boolean === "union" && paths.map((d, i) => <path key={i} d={d} style={{ fill }} />)}
      {n.boolean === "exclude" && <path d={paths.join("")} fillRule="evenodd" style={{ fill }} />}
      {n.boolean === "subtract" && <><mask id={id} maskUnits="userSpaceOnUse" {...all}><rect {...all} fill="#fff" />{paths.slice(1).map((d, i) => <path key={i} d={d} fill="#000" />)}</mask><path d={paths[0]} mask={`url(#${id})`} style={{ fill }} /></>}
      {n.boolean === "intersect" && <>{paths.slice(1).map((d, i) => <clipPath key={i} id={`${id}-${i}`} clipPath={i ? `url(#${id}-${i - 1})` : undefined}><path d={d} /></clipPath>)}<path d={paths[0]} clipPath={paths.length > 1 ? `url(#${id}-${paths.length - 2})` : undefined} style={{ fill }} /></>}
    </svg>
  );
}

/** Follows the site address, which can arrive or change after the document. */
function Page({ n }: { n: CanvasNode }) {
  const base = use((s) => s.base), url = pageUrl(n.route ?? "/", base);
  return <Screen id={n.id} shotKey={`page:${url}`} url={url} title={n.name ?? n.route ?? "/"} x={n.x ?? 0} y={n.y ?? 0} width={n.width} height={n.height} />;
}
