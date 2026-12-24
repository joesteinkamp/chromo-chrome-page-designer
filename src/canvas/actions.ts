/** Commands shared by the keyboard, toolbar and inspector. */
import { isContainer, newId, type CanvasNode, type CanvasOp } from "../../companion/src/canvas-model";
import { boxOf, union } from "./geometry";
import { isAuto } from "./shapes";
import { cloneNode, commit, get, node, notify, readonly, select, selected } from "./store";

const round = (n: number) => Math.round(n * 100) / 100;
/** Selected nodes, minus any inside another selected node. */
export function roots(): string[] {
  const ids = get().selection;
  return ids.filter((id) => { let p = node(id)?.parent; while (p) { if (ids.includes(p.id)) return false; p = node(p.id)?.parent ?? null; } return true; });
}
export function removeSelected() { const ids = roots(); if (ids.length && commit(ids.map((id) => ({ op: "remove", id })))) select([]); }
export function nudge(dx: number, dy: number) {
  commit(roots().flatMap((id): CanvasOp[] => { const f = node(id)!; if (isAuto(f.parent)) return []; return [{ op: "update", id, set: { x: (f.node.x ?? 0) + dx, y: (f.node.y ?? 0) + dy } }]; }));
}
export function duplicate(dx = 24, dy = 24): string[] {
  const copies: string[] = [];
  const ops = roots().map((id): CanvasOp => { const f = node(id)!; const c = cloneNode(f.node); if (!isAuto(f.parent)) { c.x = (c.x ?? 0) + dx; c.y = (c.y ?? 0) + dy; } copies.push(c.id); return { op: "add", node: c, parent: f.parent?.id, index: f.index + 1 }; });
  if (commit(ops)) select(copies);
  return copies;
}
export function order(to: "front" | "back" | "up" | "down") {
  commit(roots().map((id): CanvasOp => { const f = node(id)!; const last = f.list.length - 1; return { op: "move", id, parent: f.parent?.id, index: to === "front" ? last : to === "back" ? 0 : Math.min(last, Math.max(0, f.index + (to === "up" ? 1 : -1))) }; }));
}
export function align(edge: "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom") {
  const ids = roots(), all = ids.map((id) => ({ id, b: boxOf(id), f: node(id)! })).filter((x) => x.b && !isAuto(x.f.parent));
  if (!all.length) return;
  const to = all.length > 1 ? union(all.map((x) => x.b)) : all[0].f.parent ? boxOf(all[0].f.parent.id) : null;
  if (!to) { notify("Select two or more objects to align them."); return; }
  commit(all.map(({ id, b, f }) => {
    const dx = edge === "left" ? to.x - b!.x : edge === "right" ? to.x + to.w - b!.x - b!.w : edge === "hcenter" ? to.x + to.w / 2 - b!.x - b!.w / 2 : 0;
    const dy = edge === "top" ? to.y - b!.y : edge === "bottom" ? to.y + to.h - b!.y - b!.h : edge === "vcenter" ? to.y + to.h / 2 - b!.y - b!.h / 2 : 0;
    return { op: "update", id, set: { x: round((f.node.x ?? 0) + dx), y: round((f.node.y ?? 0) + dy) } } as CanvasOp;
  }));
}
export function distribute(axis: "x" | "y") {
  const all = roots().map((id) => ({ id, b: boxOf(id)!, f: node(id)! })).filter((x) => x.b && !isAuto(x.f.parent));
  if (all.length < 3) { notify("Select three or more objects to space them out."); return; }
  const k = axis === "x" ? "w" : "h";
  all.sort((a, b) => a.b[axis] - b.b[axis]);
  const first = all[0].b, last = all[all.length - 1].b;
  const gap = (last[axis] + last[k] - first[axis] - all.reduce((s, x) => s + x.b[k], 0)) / (all.length - 1);
  let at = first[axis];
  commit(all.map(({ id, b, f }) => { const d = at - b[axis]; at += b[k] + gap; return { op: "update", id, set: { [axis]: round((f.node[axis] ?? 0) + d) } } as CanvasOp; }));
}

/** Put the selection in a new container at the same place. */
export function wrap(type: "group" | "frame", extra: Partial<CanvasNode> = {}) {
  const ids = roots();
  if (!ids.length) return;
  const f = node(ids[0])!;
  if (ids.some((id) => node(id)!.parent?.id !== f.parent?.id)) { notify("Select objects inside the same frame."); return; }
  if (ids.some((id) => node(id)!.node.type === "page")) { notify("Pages cannot be grouped."); return; }
  const items = ids.map((id) => ({ id, b: boxOf(id)!, i: node(id)!.index, n: node(id)!.node })).sort((a, b) => a.i - b.i);
  const b = union(items.map((x) => x.b))!;
  const at = f.parent ? boxOf(f.parent.id)! : { x: 0, y: 0 };
  const id = newId(type[0]);
  const auto = extra.style?.display === "flex";
  if (auto) { const row = b.w > b.h; extra.style = { ...extra.style, flexDirection: row ? "row" : "column" }; items.sort((p, q) => (row ? p.b.x - q.b.x : p.b.y - q.b.y)); }
  const ops: CanvasOp[] = [{ op: "add", parent: f.parent?.id, index: items[items.length - 1].i + 1, node: { id, type, ...(type === "frame" && !f.parent ? { status: "idea" as const } : {}), x: round(b.x - at.x), y: round(b.y - at.y), ...(auto ? {} : { width: round(b.w), height: round(b.h) }), ...extra, children: [] } }];
  for (const it of items) { ops.push({ op: "move", id: it.id, parent: id }); ops.push({ op: "update", id: it.id, set: { x: round(it.b.x - b.x), y: round(it.b.y - b.y) } }); }
  if (commit(ops)) select([id]);
}
export function unwrap() {
  const out: string[] = [], ops: CanvasOp[] = [];
  for (const id of roots()) {
    const f = node(id)!;
    if (!isContainer(f.node)) continue;
    const auto = isAuto(f.node), own = boxOf(id)!, at = f.parent ? boxOf(f.parent.id)! : { x: 0, y: 0 };
    (f.node.children ?? []).forEach((c, i) => { const b = boxOf(c.id); ops.push({ op: "move", id: c.id, parent: f.parent?.id, index: f.index + i }); ops.push({ op: "update", id: c.id, set: { x: round(auto && b ? b.x - at.x : own.x - at.x + (c.x ?? 0)), y: round(auto && b ? b.y - at.y : own.y - at.y + (c.y ?? 0)) } }); out.push(c.id); });
    ops.push({ op: "remove", id });
  }
  if (ops.length && commit(ops)) select(out);
}
export function toggleAuto() {
  const n = selected();
  if (n.length === 1 && n[0].type === "frame") {
    const f = n[0];
    if (isAuto(f)) { // freeze children where they are
      const at = boxOf(f.id)!;
      commit([...(f.children ?? []).flatMap((c): CanvasOp[] => { const b = boxOf(c.id); return b ? [{ op: "update", id: c.id, set: { x: round(b.x - at.x), y: round(b.y - at.y) } }] : []; }), { op: "update", id: f.id, set: { width: round(at.w), height: round(at.h), style: { display: null, flexDirection: null, gap: null, padding: null, alignItems: null, justifyContent: null } as any } }]);
    } else {
      const kids = (f.children ?? []).map((c) => ({ c, b: boxOf(c.id) ?? { x: 0, y: 0, w: 0, h: 0 } }));
      const u = union(kids.map((k) => k.b)), row = !!u && u.w > u.h;
      kids.sort((a, b) => (row ? a.b.x - b.b.x : a.b.y - b.b.y));
      const gaps = kids.slice(1).map((k, i) => (row ? k.b.x - kids[i].b.x - kids[i].b.w : k.b.y - kids[i].b.y - kids[i].b.h)).filter((g) => g >= 0);
      const gap = gaps.length ? Math.round(gaps.reduce((a, b) => a + b) / gaps.length) : 16;
      const at = boxOf(f.id)!, pad = u ? Math.max(0, Math.round(Math.min(u.x - at.x, u.y - at.y))) : 16;
      commit([{ op: "update", id: f.id, set: { style: { display: "flex", flexDirection: row ? "row" : "column", gap: `${gap}px`, padding: `${pad}px`, alignItems: "flex-start" } } }, ...kids.map((k, i): CanvasOp => ({ op: "move", id: k.c.id, parent: f.id, index: i }))]);
    }
  } else wrap("frame", { style: { display: "flex", gap: "16px", padding: "16px", alignItems: "flex-start" } });
}
export function combine(kind: NonNullable<CanvasNode["boolean"]>) {
  const n = selected();
  if (n.length === 1 && n[0].type === "group") { commit([{ op: "update", id: n[0].id, set: { boolean: n[0].boolean === kind ? null : kind } }]); return; }
  if (n.length < 2 || n.some((x) => !["rect", "ellipse", "path", "group"].includes(x.type))) { notify("Select two or more shapes to combine."); return; }
  wrap("group", { boolean: kind });
}
export function mask() {
  const n = selected();
  if (n.length === 1 && n[0].type === "group") { commit([{ op: "update", id: n[0].id, set: { mask: n[0].mask ? null : true } }]); return; }
  if (n.length < 2) { notify("Select a shape and what it should clip. The lowest object becomes the mask."); return; }
  wrap("group", { mask: true });
}
export function makeInstance(id: string) {
  const f = node(id);
  if (!f) return;
  const b = boxOf(id)!;
  const n: CanvasNode = { id: newId("i"), type: "instance", name: f.node.name, ref: id, x: round(b.x + b.w + 40), y: round(b.y) };
  if (commit([...(f.node.reusable ? [] : [{ op: "update", id, set: { reusable: true } } as CanvasOp]), { op: "add", node: n }])) select([n.id]);
}
export function insert(nodes: CanvasNode[]) { if (readonly()) { notify("This canvas is view only."); return; } if (commit(nodes.map((n) => ({ op: "add", node: n })))) select(nodes.map((n) => n.id)); }
