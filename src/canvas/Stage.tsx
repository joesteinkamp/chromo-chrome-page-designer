import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Button, Notice, Pin, TextArea } from "../ds";
import { newId, type CanvasNode, type CanvasOp } from "../../companion/src/canvas-model";
import type { CommentAnchor, CommentThread } from "../../companion/src/comments-model";
import { fingerprint, locate } from "../shared/fingerprint";

import * as act from "./actions";
import { importPen, importSvg } from "./import";
import { NodeView } from "./NodeView";
import { offsetOf, Screen } from "./Screen";
import { isAuto } from "./shapes";
import { boxOf, elOf, stage, toWorld, union, viewFor, zoomAt, type Box } from "./geometry";
import { cloneNode, commit, frames, get, node, notify, openPage, pageNodes, pageUrl, pickElement, readonly, redoStep, saveImage, select, selected, serverOf, set, setView, openVariant, undoStep, use, fail, type Tool } from "./store";

const KEYS: Record<string, Tool> = { v: "select", h: "hand", f: "frame", r: "rect", o: "ellipse", l: "line", t: "text", n: "note", p: "pen", c: "comment" };
const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
const round = (n: number) => Math.round(n);
interface Pt { x: number; y: number; hx?: number; hy?: number }
interface Compose { x: number; y: number; anchor: CommentAnchor }

/** Node ids under an element, deepest first. Parts of an instance count as the instance. */
function chain(target: EventTarget | null): string[] {
  const out: string[] = [];
  for (let el = (target as Element | null)?.closest?.("[data-node]"); el; el = el.parentElement?.closest("[data-node]") ?? null) { const id = el.getAttribute("data-node")!; if (!id.includes("/") && node(id)) out.push(id); }
  return out;
}
/** Like other design tools: click selects at the current level, Cmd-click goes deepest. */
function choose(ids: string[], deep: boolean): string | null {
  if (!ids.length) return null;
  if (deep) return ids[0];
  for (const sel of get().selection) {
    const parent = node(sel)?.parent?.id;
    if (ids.includes(sel)) return sel;
    if (parent) { const at = ids.indexOf(parent); if (at > 0) return ids[at - 1]; }
  }
  return ids[ids.length - 1];
}

/** The page element under the pointer, inside its picture. */
export function elementAt(id: string, cx: number, cy: number): Element | null {
  const doc = frames.get(id), box = elOf(id)?.getBoundingClientRect(), f = elOf(id)?.querySelector<HTMLIFrameElement>("iframe:last-of-type");
  if (!doc || !box || !f || !doc.defaultView) return null;
  const k = box.width / f.offsetWidth;
  const x = (cx - box.left) / k, y = (cy - box.top) / k + offsetOf(id);
  let el = doc.elementFromPoint(x, y);
  while (el?.shadowRoot) { const inner = el.shadowRoot.elementFromPoint(x, y); if (!inner || inner === el) break; el = inner; }
  return el?.closest("[data-pd-id]") ?? null;
}
/** A page element's place on the canvas. */
function elementBox(id: string, el: Element): Box | null {
  const b = boxOf(id), f = elOf(id)?.querySelector<HTMLIFrameElement>("iframe:last-of-type");
  if (!b || !f) return null;
  const k = b.w / f.offsetWidth, r = el.getBoundingClientRect();
  return { x: b.x + r.left * k, y: b.y + (r.top - offsetOf(id)) * k, w: r.width * k, h: r.height * k };
}
function byPdId(doc: Document | ShadowRoot, id: number): Element | null {
  const e = doc.querySelector(`[data-pd-id="${id}"]`);
  if (e) return e;
  for (const h of doc.querySelectorAll("*")) if (h.shadowRoot) { const x = byPdId(h.shadowRoot, id); if (x) return x; }
  return null;
}

export function Stage({ threads, onComment, onPin }: { threads: CommentThread[]; onComment: (text: string, anchor: CommentAnchor) => Promise<void>; onPin: (id: string) => void }) {
  const tool = use((s) => s.tool);
  const view = use((s) => s.view);
  const [draw, setDraw] = useState<Box | null>(null);
  const [guides, setGuides] = useState<Array<{ x?: number; y?: number }>>([]);
  const [pen, setPen] = useState<Pt[]>([]);
  const [edit, setEdit] = useState<string | null>(null);
  const [compose, setCompose] = useState<Compose | null>(null);
  const [tick, setTick] = useState(0);
  const [space, setSpace] = useState(false);
  const penRef = useRef(pen); penRef.current = pen;
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { stage.el = root.current; }, []);

  const finishPen = (closed: boolean) => {
    const p = penRef.current;
    setPen([]); set({ tool: "select" });
    if (p.length < 2) return;
    const seg = (a: Pt, b: Pt) => (a.hx !== undefined || b.hx !== undefined ? `C${a.hx ?? a.x} ${a.hy ?? a.y} ${b.hx !== undefined ? 2 * b.x - b.hx : b.x} ${b.hy !== undefined ? 2 * b.y - b.hy : b.y} ${b.x} ${b.y}` : `L${b.x} ${b.y}`);
    let d = `M${p[0].x} ${p[0].y}` + p.slice(1).map((q, i) => seg(p[i], q)).join("");
    if (closed) d += seg(p[p.length - 1], p[0]) + "Z";
    const probe = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d); probe.append(path); probe.style.cssText = "position:absolute;visibility:hidden"; document.body.append(probe);
    const b = path.getBBox(); probe.remove();
    const w = Math.max(1, b.width), h = Math.max(1, b.height);
    act.insert([{ id: newId("p"), type: "path", x: round(b.x), y: round(b.y), width: round(w), height: round(h), viewBox: `${b.x} ${b.y} ${w} ${h}`, d, style: closed ? { fill: "#d4d4d8" } : { stroke: "#18181b", strokeWidth: 2 } }]);
  };

  // --- Wheel: pan, or zoom at the pointer ---
  useEffect(() => {
    const el = root.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, get().view.z * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.01)));
      else { const v = get().view, k = e.deltaMode ? 20 : 1; setView({ ...v, x: v.x - (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k, y: v.y - (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * k }); }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  // --- Keyboard and clipboard ---
  useEffect(() => {
    const typing = (e: Event) => !!(e.target as HTMLElement).closest?.("input,textarea,select,[contenteditable]");
    const down = (e: KeyboardEvent) => {
      if (typing(e) || document.querySelector("dialog[open]")) return;
      // Buttons and links keep their own keys.
      if ((e.key === " " || e.key === "Enter") && (e.target as HTMLElement).closest?.("button, a, summary")) return;
      const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
      const go = (fn: () => void) => { e.preventDefault(); fn(); };
      if (e.key === " ") return go(() => setSpace(true));
      if (mod && k === "z") return go(e.shiftKey ? redoStep : undoStep);
      if (mod && k === "g") return go(() => (e.shiftKey ? act.unwrap() : act.wrap("group")));
      if (mod && k === "d") return go(() => act.duplicate());
      if (mod && k === "a") return go(() => select(get().doc.nodes.map((n) => n.id)));
      if (mod && k === "0") return go(() => zoomAt(innerWidth / 2, innerHeight / 2, 1));
      if (mod && (k === "=" || k === "+")) return go(() => zoomAt(innerWidth / 2, innerHeight / 2, get().view.z * 1.25));
      if (mod && k === "-") return go(() => zoomAt(innerWidth / 2, innerHeight / 2, get().view.z / 1.25));
      if (mod) return;
      if (e.shiftKey && e.code === "Digit1") return go(fit);
      if (e.shiftKey && e.code === "Digit2") return go(() => { const b = union(get().selection.map(boxOf)); if (b) setView(viewFor(b)); });
      if (e.shiftKey && k === "a") return go(act.toggleAuto);
      if (e.key === "Escape") return go(() => {
        if (penRef.current.length) finishPen(false);
        else if (get().tool !== "select") set({ tool: "select" });
        else if (get().hit) set({ hit: null });
        else { const p = get().selection.length === 1 ? node(get().selection[0])?.parent : null; select(p ? [p.id] : []); }
        setCompose(null);
      });
      if (e.key === "Enter") return go(() => { if (penRef.current.length) return finishPen(false); const n = selected()[0]; if (n?.type === "text" || n?.type === "note") setEdit(n.id); else if (n?.children?.length) select([n.children[0].id]); });
      if (e.key === "Backspace" || e.key === "Delete") return go(act.removeSelected);
      if (e.key.startsWith("Arrow")) { const n = e.shiftKey ? 10 : 1; return go(() => act.nudge(e.key === "ArrowLeft" ? -n : e.key === "ArrowRight" ? n : 0, e.key === "ArrowUp" ? -n : e.key === "ArrowDown" ? n : 0)); }
      if (k === "]") return go(() => act.order(e.altKey ? "up" : "front"));
      if (k === "[") return go(() => act.order(e.altKey ? "down" : "back"));
      if (!e.shiftKey && !e.altKey && KEYS[k]) go(() => set({ tool: readonly() && !["select", "hand", "comment"].includes(KEYS[k]) ? "select" : KEYS[k] }));
    };
    const up = (e: KeyboardEvent) => { if (e.key === " ") setSpace(false); };
    const copy = (e: ClipboardEvent) => {
      if (typing(e) || !act.roots().length || getSelection()?.toString()) return;
      e.preventDefault();
      e.clipboardData!.setData("text/plain", JSON.stringify({ chromoNodes: act.roots().map((id) => ({ ...node(id)!.node, x: boxOf(id)?.x ?? 0, y: boxOf(id)?.y ?? 0 })) }));
      if (e.type === "cut") act.removeSelected();
    };
    const paste = (e: ClipboardEvent) => {
      if (typing(e)) return;
      const files = [...(e.clipboardData?.files ?? [])], text = e.clipboardData?.getData("text/plain") ?? "";
      const r = root.current!.getBoundingClientRect(), at = toWorld(r.left + r.width / 2, r.top + r.height / 2);
      if (files.length) { e.preventDefault(); void addFiles(files, at.x, at.y); return; }
      try {
        const v = JSON.parse(text);
        if (Array.isArray(v?.chromoNodes)) { e.preventDefault(); act.insert(v.chromoNodes.map((n: CanvasNode) => { const c = cloneNode(n); c.x = (c.x ?? 0) + 24; c.y = (c.y ?? 0) + 24; return c; })); return; }
      } catch { /* ordinary text */ }
      if (/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(text)) { e.preventDefault(); try { act.insert([importSvg(text, round(at.x), round(at.y))]); } catch (x) { fail(x); } }
      else if (text.trim()) { e.preventDefault(); act.insert([{ id: newId("t"), type: "text", text: text.trim().slice(0, 5000), x: round(at.x), y: round(at.y) }]); }
    };
    addEventListener("keydown", down); addEventListener("keyup", up); document.addEventListener("copy", copy); document.addEventListener("cut", copy); document.addEventListener("paste", paste);
    return () => { removeEventListener("keydown", down); removeEventListener("keyup", up); document.removeEventListener("copy", copy); document.removeEventListener("cut", copy); document.removeEventListener("paste", paste); };
  }, []);

  // --- Pointer ---

  /** Follow the pointer until release. */
  const track = (e: React.PointerEvent, move: (dx: number, dy: number, e: PointerEvent) => void, end: (moved: boolean, e: PointerEvent) => void) => {
    const x = e.clientX, y = e.clientY;
    let moved = false;
    const m = (p: PointerEvent) => { if (!moved && Math.hypot(p.clientX - x, p.clientY - y) < 3) return; moved = true; move(p.clientX - x, p.clientY - y, p); };
    const u = (p: PointerEvent) => { removeEventListener("pointermove", m); removeEventListener("pointerup", u); removeEventListener("pointercancel", u); end(moved, p); };
    addEventListener("pointermove", m); addEventListener("pointerup", u); addEventListener("pointercancel", u);
  };
  const parentAt = (e: { clientX: number; clientY: number }, not: string[] = []): CanvasNode | null => {
    for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
      const id = chain(el).find((i) => { const n = node(i)!.node; return (n.type === "frame" || n.type === "section" || n.type === "variants") && !not.some((x) => x === i || inside(i, x)); });
      if (id) return node(id)!.node;
    }
    return null;
  };

  const onDown = (e: React.PointerEvent) => {
    if ((e.target as Element).closest("[data-ui]")) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    setCompose(null);
    const v = get().view, start = toWorld(e.clientX, e.clientY);
    if (e.button === 1 || space || tool === "hand") { e.preventDefault(); track(e, (dx, dy) => setView({ ...v, x: v.x + dx, y: v.y + dy }), () => {}); return; }
    if (e.button !== 0) return;

    if (tool === "pen") {
      const p = penRef.current;
      if (p.length > 1 && Math.hypot(p[0].x - start.x, p[0].y - start.y) * v.z < 8) { finishPen(true); return; }
      const pt: Pt = { x: round(start.x), y: round(start.y) };
      const next = [...p, pt]; setPen(next);
      track(e, (dx, dy) => { pt.hx = round(pt.x + dx / v.z); pt.hy = round(pt.y + dy / v.z); setPen([...next]); }, () => {});
      return;
    }
    if (tool === "comment") { beginComment(e); return; }
    if (tool !== "select") {
      const parent = parentAt(e), at = parent ? boxOf(parent.id)! : { x: 0, y: 0 };
      const make = (b: Box, dir = { x: 1, y: 1 }) => {
        const n: CanvasNode = { id: newId(tool[0]), type: tool as CanvasNode["type"], x: round(b.x - at.x), y: round(b.y - at.y) };
        if (tool === "text") Object.assign(n, { text: "Text", ...(b.w > 10 ? { width: round(b.w) } : {}) });
        else if (tool === "note") Object.assign(n, { text: "", width: Math.max(220, round(b.w)) });
        else if (tool === "line") Object.assign(n, { width: round(b.w), height: round(b.h), ...(dir.x * dir.y < 0 ? { d: `M0 ${round(b.h)}L${round(b.w)} 0` } : {}) });
        else Object.assign(n, { width: round(b.w), height: round(b.h) });
        if (tool === "frame") Object.assign(n, { style: { background: "#ffffff" }, children: [], ...(parent ? {} : { status: "idea", name: "New design" }) });
        if (commit([{ op: "add", node: n, parent: parent?.id }])) { select([n.id]); if (tool === "text" || tool === "note") requestAnimationFrame(() => setEdit(n.id)); }
        set({ tool: "select" });
      };
      let b: Box = { ...start, w: 0, h: 0 }, dir = { x: 1, y: 1 };
      track(e, (dx, dy, p) => {
        let w = dx / v.z, h = dy / v.z;
        if (p.shiftKey) { if (tool === "line") { if (Math.abs(w) > Math.abs(h)) h = 0; else w = 0; } else { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w) * m; h = Math.sign(h) * m; } }
        dir = { x: Math.sign(w) || 1, y: Math.sign(h) || 1 };
        b = { x: Math.min(start.x, start.x + w), y: Math.min(start.y, start.y + h), w: Math.abs(w), h: Math.abs(h) }; setDraw(b);
      }, (moved) => { setDraw(null); make(moved ? b : { ...start, w: tool === "frame" ? 1440 : tool === "line" ? 120 : tool === "text" || tool === "note" ? 0 : 120, h: tool === "frame" ? 900 : tool === "line" ? 0 : 120 }, dir); });
      return;
    }

    const label = (e.target as Element).closest("[data-label]")?.getAttribute("data-label");
    const id = label && node(label) ? label : choose(chain(e.target), e.metaKey || e.ctrlKey);
    if (!id) {
      const screen = (e.target as Element).closest("[data-screen]")?.getAttribute("data-node");
      const keep = e.shiftKey ? get().selection : [];
      if (!screen) select(keep);
      track(e, (dx, dy) => {
        const b = { x: Math.min(start.x, start.x + dx / v.z), y: Math.min(start.y, start.y + dy / v.z), w: Math.abs(dx / v.z), h: Math.abs(dy / v.z) };
        setDraw(b);
        const hits = get().doc.nodes.filter((n) => { const q = boxOf(n.id); return q && q.x < b.x + b.w && q.x + q.w > b.x && q.y < b.y + b.h && q.y + q.h > b.y; }).map((n) => n.id);
        select([...new Set([...keep, ...hits])]);
      }, (moved, p) => { setDraw(null); if (!moved && screen) clickScreen(screen, p); });
      return;
    }
    const was = get().selection;
    if (e.shiftKey) { select(was.includes(id) ? was.filter((x) => x !== id) : [...was, id]); return; }
    if (!was.includes(id)) select([id]);
    dragSelection(e, id, () => { if (was.length > 1) select([id]); if (node(id)?.node.type === "page" && !label) clickScreen(id, e); else if (get().hit) set({ hit: null }); });
  };

  const clickScreen = (id: string, e: { clientX: number; clientY: number }) => {
    const key = elOf(id)?.dataset.screen, url = elOf(id)?.dataset.url;
    const snap = key ? get().shots[key]?.snap : undefined, el = elementAt(id, e.clientX, e.clientY);
    // A variant's code is usually off the page and its server stopped.
    if (key?.startsWith("variant:")) { notify("Double-click to open this variant and use it."); return; }
    if (!key || !url || !snap || !el) return;
    void pickElement(id, key, url, el, snap.session);
  };

  const dragSelection = (e: React.PointerEvent, id: string, click: () => void) => {
    const v = get().view;
    const ids = act.roots().filter((i) => !node(i)!.node.locked);
    const els = ids.map(elOf), from = ids.map(boxOf), whole = union(from);
    const near = whole ? snapLines(ids) : { xs: [], ys: [] };
    const old = els.map((x) => x?.style.transform ?? "");
    let d = { x: 0, y: 0 };
    track(e, (dx, dy, p) => {
      if (readonly() || !whole) return;
      d = { x: dx / v.z, y: dy / v.z };
      if (p.shiftKey) { if (Math.abs(d.x) > Math.abs(d.y)) d.y = 0; else d.x = 0; }
      const g: Array<{ x?: number; y?: number }> = [];
      if (!p.ctrlKey) {
        const sx = snap([whole.x + d.x, whole.x + d.x + whole.w / 2, whole.x + d.x + whole.w], near.xs, 6 / v.z), sy = snap([whole.y + d.y, whole.y + d.y + whole.h / 2, whole.y + d.y + whole.h], near.ys, 6 / v.z);
        if (sx) { d.x += sx.by; g.push({ x: sx.at }); } if (sy) { d.y += sy.by; g.push({ y: sy.at }); }
      }
      els.forEach((el, i) => { if (el) { el.style.transform = `translate(${d.x}px, ${d.y}px) ${old[i]}`; el.style.zIndex = "5"; } });
      setGuides(g); setTick((t) => t + 1);
    }, (moved, p) => {
      els.forEach((el, i) => { if (el) { el.style.transform = old[i]; el.style.zIndex = ""; } });
      setGuides([]);
      if (!moved) { click(); return; }
      if (readonly()) return;
      if (p.altKey) { act.duplicate(round(d.x), round(d.y)); return; }
      drop(ids, from, d, p);
    });
  };

  const drop = (ids: string[], from: Array<Box | null>, d: { x: number; y: number }, p: PointerEvent) => {
    const onlyDesign = ids.every((i) => node(i)!.node.type !== "page");
    const to = onlyDesign ? parentAt(p, ids) : null, at = to ? boxOf(to.id)! : { x: 0, y: 0 };
    const ops: CanvasOp[] = [];
    ids.forEach((i, n) => {
      const f = node(i)!, b = from[n]!, same = (f.parent?.id ?? null) === (to?.id ?? null) || (f.parent?.type === "group");
      if (same && !isAuto(f.parent)) { ops.push({ op: "update", id: i, set: { x: round((f.node.x ?? 0) + d.x), y: round((f.node.y ?? 0) + d.y) } }); return; }
      if (to && isAuto(to)) {
        const row = !String(to.style?.flexDirection ?? "row").startsWith("column"), c = row ? b.x + d.x + b.w / 2 : b.y + d.y + b.h / 2;
        const rest = (to.children ?? []).filter((k) => !ids.includes(k.id));
        const index = rest.filter((k) => { const q = boxOf(k.id); return q && (row ? q.x + q.w / 2 : q.y + q.h / 2) < c; }).length + n;
        ops.push({ op: "move", id: i, parent: to.id, index });
      } else { ops.push({ op: "move", id: i, parent: to?.id }); ops.push({ op: "update", id: i, set: { x: round(b.x + d.x - at.x), y: round(b.y + d.y - at.y) } }); }
    });
    commit(ops); setTick((t) => t + 1);
  };

  const resize = (e: React.PointerEvent, h: string, id: string) => {
    e.stopPropagation();
    const f = node(id)!, b = boxOf(id)!, v = get().view, page = f.node.type === "page", lines = snapLines([id]);
    let n = b;
    track(e, (dx, dy, p) => {
      let x = b.x, y = b.y, w = b.w, hh = b.h, mx = dx / v.z, my = dy / v.z;
      const s = (edge: number, list: number[]) => (p.ctrlKey ? 0 : snap([edge], list, 6 / v.z)?.by ?? 0);
      if (h.includes("e")) { mx += s(b.x + b.w + mx, lines.xs); w = Math.max(1, b.w + mx); } if (h.includes("w")) { mx += s(b.x + mx, lines.xs); w = Math.max(1, b.w - mx); x = b.x + b.w - w; }
      if (h.includes("s")) { my += s(b.y + b.h + my, lines.ys); hh = Math.max(1, b.h + my); } if (h.includes("n")) { my += s(b.y + my, lines.ys); hh = Math.max(1, b.h - my); y = b.y + b.h - hh; }
      if (page || p.shiftKey) { const k = h === "n" || h === "s" ? hh / b.h : w / b.w; w = b.w * k; hh = b.h * k; if (h.includes("w")) x = b.x + b.w - w; if (h.includes("n")) y = b.y + b.h - hh; }
      n = { x, y, w, h: hh }; setDraw(n);
    }, (moved) => {
      setDraw(null);
      if (!moved) return;
      const auto = isAuto(f.parent);
      // Scaling a page keeps its shape, so its cropped height scales with it.
      const height = page ? (f.node.height ? round((f.node.height * n.w) / b.w) : undefined) : round(n.h);
      commit([{ op: "update", id, set: { ...(auto ? {} : { x: round((f.node.x ?? 0) + n.x - b.x), y: round((f.node.y ?? 0) + n.y - b.y) }), width: round(n.w), ...(height === undefined ? {} : { height }) } }]);
    });
  };

  const beginComment = (e: React.PointerEvent) => {
    e.preventDefault();
    const screen = (e.target as Element).closest("[data-screen]")?.getAttribute("data-node"), id = screen ?? chain(e.target)[0];
    if (!id || !node(id)) { notify("Click a page or a design to comment on it."); return; }
    const box = elOf(id)!.getBoundingClientRect(), n = node(id)?.node;
    const el = n?.type === "page" ? elementAt(id, e.clientX, e.clientY) : null, src = get().source;
    const part = (v: number, a: number, s: number) => Math.min(1, Math.max(0, s ? (v - a) / s : 0.5));
    const snapNow = n?.type === "page" ? get().shots[`page:${pageUrl(n.route!)}`]?.snap : undefined;
    if (el && n) {
      const q = elementBox(id, el)!, p = toWorld(e.clientX, e.clientY);
      setCompose({ x: e.clientX, y: e.clientY, anchor: { path: n.route ?? "/", viewport: { width: snapNow?.width ?? 1440, height: snapNow?.viewportHeight ?? 900 }, offset: { x: part(p.x, q.x, q.w), y: part(p.y, q.y, q.h) }, fingerprint: fingerprint(el) } });
    } else setCompose({ x: e.clientX, y: e.clientY, anchor: { path: n?.route ?? "/", viewport: { width: 1440, height: 900 }, offset: { x: part(e.clientX, box.left, box.width), y: part(e.clientY, box.top, box.height) }, canvas: { file: src?.kind === "project" ? src.file : "", node: id } } });
    set({ tool: "select" });
  };

  const onDouble = (e: React.MouseEvent) => {
    if ((e.target as Element).closest("[data-ui]") || tool !== "select") return;
    const ids = chain(e.target), sel = get().selection[0];
    const screen = (e.target as Element).closest<HTMLElement>("[data-screen]");
    if (screen) { const url = screen.dataset.url; if (url && screen.dataset.screen!.startsWith("page:")) void openPage(url, get().hit?.node === screen.dataset.node ? get().hit : null); else if (screen.dataset.screen!.startsWith("variant:")) void openVariant(screen.dataset.screen!).catch(fail); return; }
    const at = ids.indexOf(sel), next = at > 0 ? ids[at - 1] : ids[0];
    if (!next) return;
    const n = node(next)!.node;
    select([next]);
    if ((n.type === "text" || n.type === "note") && !readonly()) setEdit(next);
  };

  const cursor = space || tool === "hand" ? "grab" : tool === "select" ? "default" : tool === "text" ? "text" : "crosshair";
  return (
    <div ref={root} className="cv-stage" style={{ cursor, "--z": view.z } as CSSProperties} onPointerDown={onDown} onDoubleClick={onDouble}
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const p = toWorld(e.clientX, e.clientY); void addFiles([...e.dataTransfer.files], p.x, p.y); }}>
      <div className="cv-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}><World /></div>
      <Marks tick={tick} draw={draw} guides={guides} pen={pen} onResize={resize} />
      <Pins threads={threads} onPin={onPin} />
      {edit && <TextEditor id={edit} onDone={() => setEdit(null)} />}
      {compose && <Composer c={compose} onDone={() => setCompose(null)} onSend={onComment} />}
    </div>
  );
}

export function fit() { const extra = [...(stage.el?.querySelectorAll<HTMLElement>('[data-node^="~"]') ?? [])].map((e) => e.dataset.node!); const b = union([...get().doc.nodes.map((n) => n.id), ...extra].map(boxOf)); if (b) setView(viewFor(b)); }
function inside(id: string, of: string): boolean { let p = node(id)?.parent; while (p) { if (p.id === of) return true; p = node(p.id)?.parent ?? null; } return false; }

function snapLines(ids: string[]): { xs: number[]; ys: number[] } {
  const parent = node(ids[0])?.parent, list = parent ? parent.children ?? [] : get().doc.nodes, xs: number[] = [], ys: number[] = [];
  const add = (b: Box | null) => { if (b) { xs.push(b.x, b.x + b.w / 2, b.x + b.w); ys.push(b.y, b.y + b.h / 2, b.y + b.h); } };
  for (const n of list) if (!ids.includes(n.id)) add(boxOf(n.id));
  if (parent) add(boxOf(parent.id));
  return { xs, ys };
}
function snap(edges: number[], lines: number[], max: number): { by: number; at: number } | null {
  let best: { by: number; at: number } | null = null;
  for (const e of edges) for (const l of lines) { const by = l - e; if (Math.abs(by) <= max && (!best || Math.abs(by) < Math.abs(best.by))) best = { by, at: l }; }
  return best;
}

export async function addFiles(files: File[], x: number, y: number): Promise<void> {
  if (readonly()) { notify("This canvas is view only."); return; }
  for (const f of files) {
    try {
      if (/\.pen$/i.test(f.name)) { const r = importPen(await f.text(), round(x), round(y)); act.insert(r.nodes); notify(r.skipped.length ? `Imported ${f.name}. Not supported yet: ${r.skipped.join(", ")}.` : `Imported ${f.name}.`); }
      else if (/svg/.test(f.type) || /\.svg$/i.test(f.name)) act.insert([importSvg(await f.text(), round(x), round(y))]);
      else if (/^image\/(png|jpeg|webp|gif)$/.test(f.type)) {
        const url = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = no; r.readAsDataURL(f); });
        const b = await createImageBitmap(f), k = Math.min(1, 800 / b.width);
        act.insert([{ id: newId("img"), type: "image", name: f.name, src: await saveImage(url), x: round(x), y: round(y), width: round(b.width * k), height: round(b.height * k) }]);
      } else notify(`${f.name} is not an image, SVG or .pen file.`, true);
    } catch (e) { fail(e); }
    x += 40; y += 40;
  }
}

/** Everything drawn on the canvas. Does not re-render when only the view moves. */
function World() {
  const doc = use((s) => s.doc), tokens = use((s) => s.tokens), variants = use((s) => s.variants), compare = use((s) => s.compare), base = use((s) => s.base), project = use((s) => s.project), shots = use((s) => s.shots), expanded = use((s) => s.expanded);
  const vars = useMemo(() => Object.fromEntries(tokens.filter((t) => t.name.startsWith("--")).map((t) => [t.name, t.value])), [tokens]);
  const extra: React.ReactNode[] = [];
  const drop = new Map<string, number>();
  const under = (route: string) => {
    const p = pageNodes().find((n) => n.route === route);
    const s = p && shots[`page:${pageUrl(route)}`]?.snap;
    const k = p?.width && s ? p.width / s.width : 1;
    const h = (p && expanded[p.id] ? s?.height ?? 900 : p?.height ? p.height / k : s?.viewportHeight ?? 900) * k;
    const y = (p?.y ?? 0) + h + 140 + (drop.get(route) ?? 0);
    drop.set(route, (drop.get(route) ?? 0) + h + 140);
    return { x: p?.x ?? 0, y, w: (s?.width ?? 1440) * k, width: p?.width, height: p?.height };
  };
  if (project?.mode === "worktree") for (const [route, on] of Object.entries(compare)) {
    if (!on) continue;
    const u = under(route), url = pageUrl(route, serverOf("checkout"));
    extra.push(<Screen key={`before${route}`} id={`~before${route}`} shotKey={`page:${url}`} url={url} title={route} badge="Before" x={u.x} y={u.y} width={u.width} height={u.height} />);
  }
  for (const set of variants) {
    const u = under(set.route);
    set.variants.forEach((v, i) => extra.push(<Screen key={`${set.id}/${v.id}`} id={`~${set.id}-${v.id}`} shotKey={`variant:${set.id}/${v.id}`} url={v.url ?? pageUrl(set.route)} title={`${v.label} · ${v.agent}${v.status === "failed" ? " · Failed" : v.status === "queued" ? " · Waiting" : v.status === "working" ? " · Working…" : ""}`} badge="Variant" focus={set.selector} x={u.x + i * (u.w + 80)} y={u.y} width={u.width} height={u.height} />));
  }

  return <div style={vars as CSSProperties}>{doc.nodes.map((n) => <NodeView key={n.id} n={n} flow={false} />)}{extra}</div>;
}

const toStage = (b: Box, v: { x: number; y: number; z: number }): CSSProperties => ({ left: b.x * v.z + v.x, top: b.y * v.z + v.y, width: b.w * v.z, height: b.h * v.z });

/** Selection boxes, handles, guides and drawing previews. */
function Marks({ tick, draw, guides, pen, onResize }: { tick: number; draw: Box | null; guides: Array<{ x?: number; y?: number }>; pen: Pt[]; onResize: (e: React.PointerEvent, h: string, id: string) => void }) {
  const view = use((s) => s.view), selection = use((s) => s.selection), hit = use((s) => s.hit), doc = use((s) => s.doc), shots = use((s) => s.shots), expanded = use((s) => s.expanded);
  const [boxes, setBoxes] = useState<Array<{ id: string; b: Box }>>([]);
  const [el, setEl] = useState<Box | null>(null);
  const [later, setLater] = useState(0);
  // Pictures and images settle after the document changes.
  useEffect(() => { const t = setTimeout(() => setLater((n) => n + 1), 250); return () => clearTimeout(t); }, [doc, shots, expanded, hit]);
  useLayoutEffect(() => {
    setBoxes(selection.map((id) => ({ id, b: boxOf(id) })).filter((x): x is { id: string; b: Box } => !!x.b));
    const d = hit && frames.get(hit.node), e = d && byPdId(d, hit.pdId);
    setEl(e ? elementBox(hit!.node, e) : null);
  }, [tick, later, selection, hit, doc, shots, expanded, view.z]);
  const one = boxes.length === 1 && !hit && !readonly() ? boxes[0] : null, type = one && node(one.id)?.node.type;
  return (
    <div className="cv-marks">
      {boxes.map(({ id, b }) => <div key={id} className={`cv-box ${hit ? "is-dim" : ""}`} style={toStage(b, view)} />)}
      {el && <div className="cv-box cv-box--el" style={toStage(el, view)} />}
      {one && !draw && type !== "icon" && HANDLES.filter((h) => type !== "page" || h.length === 2).map((h) => { const s = toStage(one.b, view) as any; return <div key={h} data-ui className="cv-handle" style={{ left: s.left + (h.includes("e") ? s.width : h.includes("w") ? 0 : s.width / 2), top: s.top + (h.includes("s") ? s.height : h.includes("n") ? 0 : s.height / 2), cursor: `${h}-resize` }} onPointerDown={(e) => onResize(e, h, one.id)} />; })}
      {one && <div className="cv-size" style={{ left: one.b.x * view.z + view.x, top: (one.b.y + one.b.h) * view.z + view.y + 6 }}>{Math.round(draw?.w ?? one.b.w)} × {Math.round(draw?.h ?? one.b.h)}</div>}
      {draw && <div className="cv-box cv-box--draw" style={toStage(draw, view)} />}
      {guides.map((g, i) => <div key={i} className="cv-guide" style={g.x !== undefined ? { left: g.x * view.z + view.x, top: 0, bottom: 0, width: 1 } : { top: g.y! * view.z + view.y, left: 0, right: 0, height: 1 }} />)}
      {pen.length > 0 && <svg className="cv-pen"><g transform={`translate(${view.x} ${view.y}) scale(${view.z})`}>
        <path d={`M${pen[0].x} ${pen[0].y}` + pen.slice(1).map((q, i) => { const a = pen[i]; return `C${a.hx ?? a.x} ${a.hy ?? a.y} ${q.hx !== undefined ? 2 * q.x - q.hx : q.x} ${q.hy !== undefined ? 2 * q.y - q.hy : q.y} ${q.x} ${q.y}`; }).join("")} fill="none" stroke="#4f9eff" strokeWidth={2 / view.z} />
        {pen.map((q, i) => <g key={i}>{q.hx !== undefined && <line x1={2 * q.x - q.hx} y1={2 * q.y - q.hy!} x2={q.hx} y2={q.hy} stroke="#4f9eff" strokeWidth={1 / view.z} />}<circle cx={q.x} cy={q.y} r={4 / view.z} fill="#fff" stroke="#4f9eff" strokeWidth={1.5 / view.z} /></g>)}</g></svg>}
    </div>
  );
}

function Pins({ threads, onPin }: { threads: CommentThread[]; onPin: (id: string) => void }) {
  const view = use((s) => s.view), doc = use((s) => s.doc), shots = use((s) => s.shots), expanded = use((s) => s.expanded);
  const [at, setAt] = useState<Array<{ id: string; n: number; x: number; y: number }>>([]);
  useEffect(() => {
    const run = () => {
      const pages = pageNodes();
      setAt(threads.flatMap((t, i) => {
        if (t.resolved) return [];
        const a = t.anchor;
        if (a.canvas) { const b = boxOf(a.canvas.node); return b ? [{ id: t.id, n: i + 1, x: b.x + b.w * a.offset.x, y: b.y + b.h * a.offset.y }] : []; }
        const p = pages.find((q) => q.route === a.path), d = p && frames.get(p.id), el = d && locate(d, a), b = el && elementBox(p.id, el), box = p && boxOf(p.id);
        if (!b || !box) return [];
        const y = b.y + b.h * a.offset.y;
        return y > box.y + box.h ? [] : [{ id: t.id, n: i + 1, x: b.x + b.w * a.offset.x, y }];
      }));
    };
    run(); const t = setTimeout(run, 400);
    return () => clearTimeout(t);
  }, [threads, doc, shots, expanded]);
  return <>{at.map((p) => <Pin key={p.id} n={p.n} data-ui className="cv-pin" style={{ left: p.x * view.z + view.x, top: p.y * view.z + view.y }} onClick={() => onPin(p.id)} />)}</>;
}

function TextEditor({ id, onDone }: { id: string; onDone: () => void }) {
  const n = node(id)?.node, view = use((s) => s.view), box = boxOf(id), el = elOf(id);
  const ref = useRef<HTMLTextAreaElement>(null), done = useRef(false);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); if (el) el.style.opacity = "0"; return () => { if (el) el.style.opacity = ""; }; }, []);
  if (!n || !box || !el) return null;
  const cs = getComputedStyle(el);
  const save = () => {
    if (done.current) return;
    done.current = true;
    const text = ref.current!.value;
    if (!text.trim() && n.type === "text") commit([{ op: "remove", id }]); else if (text !== n.text) commit([{ op: "update", id, set: { text } }]);
    onDone();
  };
  return <textarea data-ui ref={ref} className="cv-edit" defaultValue={n.text} aria-label="Edit text" onBlur={save} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) save(); }}
    style={{ ...toStage({ ...box, w: Math.max(box.w + 4, 120), h: Math.max(box.h + 4, 24) }, view), font: cs.font, fontSize: parseFloat(cs.fontSize) * view.z, lineHeight: cs.lineHeight === "normal" ? "normal" : `${parseFloat(cs.lineHeight) * view.z}px`, letterSpacing: cs.letterSpacing, textAlign: cs.textAlign as any, color: cs.color, padding: `calc(${cs.paddingTop} * ${view.z}) calc(${cs.paddingLeft} * ${view.z})`, background: n.type === "note" ? "#fde68a" : "#ffffffd0" }} />;
}

function Composer({ c, onDone, onSend }: { c: Compose; onDone: () => void; onSend: (t: string, a: CommentAnchor) => Promise<void> }) {
  const [text, setText] = useState(""), [error, setError] = useState("");
  const r = stage.el!.getBoundingClientRect();
  return (
    <form data-ui className="cv-compose" style={{ left: Math.min(c.x - r.left, r.width - 280), top: Math.min(c.y - r.top + 8, r.height - 170) }} onSubmit={(e) => { e.preventDefault(); if (text.trim()) onSend(text.trim(), c.anchor).then(onDone, (x) => setError(x.message)); }}>
      <TextArea size="sm" width="100%" isLabelHidden hasAutoFocus rows={3} label="Comment" placeholder="Write a comment" value={text} onChange={setText} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") onDone(); if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); (e.currentTarget as HTMLTextAreaElement).form!.requestSubmit(); } }} />
      {error && <Notice tone="error">{error}</Notice>}
      <div className="ag-row"><Button type="submit" size="sm" variant="primary" label="Comment" isDisabled={!text.trim()} /><Button size="sm" label="Cancel" onClick={onDone} /></div>
    </form>
  );
}
