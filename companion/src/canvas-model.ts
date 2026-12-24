/**
 * The canvas file: types, validation and edits. Pure code shared by the
 * companion and the extension, so both apply changes identically.
 */

export type NodeType =
  | "page" | "variants" | "frame" | "group" | "section"
  | "rect" | "ellipse" | "line" | "path" | "image" | "icon" | "text" | "note" | "instance";

export type Style = Record<string, string | number>;

export interface CanvasNode {
  id: string;
  type: NodeType;
  name?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  status?: "idea" | "building" | "built";
  /** page / built designs: path within the app */
  route?: string;
  /** Guidance passed to agents, never built */
  context?: string;
  text?: string;
  /** image: path under design/assets, or a data URL while unsaved */
  src?: string;
  /** path: SVG path data. icon: SVG inner markup is never stored, only a name */
  d?: string;
  icon?: string;
  viewBox?: string;
  style?: Style;
  hidden?: boolean;
  locked?: boolean;
  /** instance: the reusable group it copies, and per-node changes */
  ref?: string;
  overrides?: Record<string, { text?: string; style?: Style; hidden?: boolean }>;
  /** group/frame offered as a reusable, design-only component */
  reusable?: boolean;
  /** group: clip children to the first child's shape */
  mask?: boolean;
  /** group: combine the children's shapes */
  boolean?: "union" | "subtract" | "intersect" | "exclude";
  /** variants: what each child is a variant of */
  source?: { route: string; selector?: string };
  children?: CanvasNode[];
}

export interface CanvasDoc {
  version: 1;
  name: string;
  allowedOrigins?: string[];
  nodes: CanvasNode[];
}

export type CanvasOp =
  | { op: "add"; node: CanvasNode; parent?: string; index?: number }
  /** Shallow merge. null removes a key. `style` merges one level deeper. */
  | { op: "update"; id: string; set: { [K in keyof CanvasNode]?: CanvasNode[K] | null } }
  | { op: "remove"; id: string }
  | { op: "move"; id: string; parent?: string; index?: number }
  | { op: "doc"; set: { name?: string; allowedOrigins?: string[] } };

export const NODE_TYPES: NodeType[] = [
  "page", "variants", "frame", "group", "section", "rect", "ellipse", "line",
  "path", "image", "icon", "text", "note", "instance",
];
const CONTAINERS = new Set<NodeType>(["variants", "frame", "group", "section"]);
export const isContainer = (n: CanvasNode) => CONTAINERS.has(n.type);

const KEY_ORDER = [
  "version", "name", "allowedOrigins", "nodes",
  "id", "type", "status", "route", "ref", "source", "x", "y", "width", "height",
  "hidden", "locked", "reusable", "mask", "boolean", "text", "src", "icon", "d", "viewBox", "style", "context", "overrides", "children",
];

export class CanvasError extends Error {}

export function emptyCanvas(name = "Canvas"): CanvasDoc {
  return { version: 1, name, nodes: [] };
}

export function newId(prefix = "n"): string {
  const bytes = new Uint8Array(6);
  (globalThis as any).crypto.getRandomValues(bytes);
  return `${prefix}-${Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 10)}`;
}

/** Throws CanvasError with a readable message if the document is not usable. */
export function validateCanvas(value: unknown): CanvasDoc {
  const doc = value as CanvasDoc;
  if (!doc || typeof doc !== "object") throw new CanvasError("The canvas file is not a JSON object.");
  if (doc.version !== 1) throw new CanvasError(`Unsupported canvas version ${String(doc.version)}.`);
  if (!Array.isArray(doc.nodes)) throw new CanvasError('"nodes" must be a list.');
  if (doc.allowedOrigins !== undefined && (!Array.isArray(doc.allowedOrigins) || doc.allowedOrigins.some((o) => typeof o !== "string"))) {
    throw new CanvasError('"allowedOrigins" must be a list of site addresses.');
  }
  const seen = new Set<string>();
  const visit = (n: CanvasNode, depth: number) => {
    if (!n || typeof n !== "object") throw new CanvasError("Every node must be an object.");
    if (typeof n.id !== "string" || !n.id) throw new CanvasError("Every node needs an id.");
    if (seen.has(n.id)) throw new CanvasError(`Two nodes share the id "${n.id}".`);
    seen.add(n.id);
    if (!NODE_TYPES.includes(n.type)) throw new CanvasError(`Node "${n.id}" has unknown type "${String(n.type)}".`);
    for (const k of ["x", "y", "width", "height"] as const) {
      if (n[k] !== undefined && !Number.isFinite(n[k])) throw new CanvasError(`Node "${n.id}": ${k} must be a number.`);
    }
    for (const k of ["name", "text", "context", "route", "src", "d", "icon"] as const) {
      if (n[k] !== undefined && typeof n[k] !== "string") throw new CanvasError(`Node "${n.id}": ${k} must be text.`);
    }
    if (n.style !== undefined && (typeof n.style !== "object" || n.style === null || Array.isArray(n.style))) {
      throw new CanvasError(`Node "${n.id}": style must be an object.`);
    }
    if (depth > 60) throw new CanvasError("The canvas is nested too deeply.");
    if (n.children !== undefined) {
      if (!Array.isArray(n.children)) throw new CanvasError(`Node "${n.id}": children must be a list.`);
      if (!isContainer(n)) throw new CanvasError(`Node "${n.id}": a ${n.type} cannot contain other nodes.`);
      n.children.forEach((c) => visit(c, depth + 1));
    }
  };
  doc.nodes.forEach((n) => visit(n, 0));
  return doc;
}

export function parseCanvas(text: string): CanvasDoc {
  let value: unknown;
  try { value = JSON.parse(text); }
  catch (e) { throw new CanvasError(`The canvas file is not valid JSON: ${(e as Error).message}`); }
  return validateCanvas(value);
}

/** Stable key order and formatting, so edits produce small Git diffs. */
export function serializeCanvas(doc: CanvasDoc): string {
  const rank = (k: string) => { const i = KEY_ORDER.indexOf(k); return i < 0 ? KEY_ORDER.length : i; };
  const order = (v: unknown, inStyle = false): unknown => {
    if (Array.isArray(v)) return v.map((x) => order(x));
    if (v && typeof v === "object") {
      const keys = Object.keys(v).filter((k) => (v as any)[k] !== undefined);
      keys.sort(inStyle ? undefined : (a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
      return Object.fromEntries(keys.map((k) => [k, order((v as any)[k], k === "style" || k === "overrides")]));
    }
    return typeof v === "number" ? Math.round(v * 100) / 100 : v;
  };
  return JSON.stringify(order(doc), null, 2) + "\n";
}

export interface Found { node: CanvasNode; parent: CanvasNode | null; list: CanvasNode[]; index: number }

export function findNode(doc: CanvasDoc, id: string): Found | null {
  const walk = (list: CanvasNode[], parent: CanvasNode | null): Found | null => {
    for (let index = 0; index < list.length; index++) {
      const node = list[index];
      if (node.id === id) return { node, parent, list, index };
      const hit = node.children && walk(node.children, node);
      if (hit) return hit;
    }
    return null;
  };
  return walk(doc.nodes, null);
}

export function walkNodes(nodes: CanvasNode[], fn: (n: CanvasNode, parent: CanvasNode | null) => void, parent: CanvasNode | null = null): void {
  for (const n of nodes) { fn(n, parent); if (n.children) walkNodes(n.children, fn, n); }
}

/**
 * Apply edits and return a new document plus the ops that undo them.
 * Edits address nodes by id, so changes to different nodes never collide.
 */
export function applyOps(input: CanvasDoc, ops: CanvasOp[]): { doc: CanvasDoc; inverse: CanvasOp[] } {
  const doc = structuredClone(input);
  const inverse: CanvasOp[] = [];
  const need = (id: string): Found => {
    const f = findNode(doc, id);
    if (!f) throw new CanvasError(`There is no node "${id}" on this canvas.`);
    return f;
  };
  const listOf = (parent?: string): CanvasNode[] => {
    if (!parent) return doc.nodes;
    const p = need(parent).node;
    if (!isContainer(p)) throw new CanvasError(`"${parent}" cannot contain other nodes.`);
    return (p.children ??= []);
  };
  for (const op of ops) {
    switch (op.op) {
      case "add": {
        const list = listOf(op.parent);
        list.splice(op.index ?? list.length, 0, structuredClone(op.node));
        inverse.unshift({ op: "remove", id: op.node.id });
        break;
      }
      case "remove": {
        const f = need(op.id);
        f.list.splice(f.index, 1);
        inverse.unshift({ op: "add", node: structuredClone(f.node), parent: f.parent?.id, index: f.index });
        break;
      }
      case "update": {
        const { node } = need(op.id);
        const back: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(op.set)) {
          if (k === "id" || k === "children") continue;
          if (k === "style" && v && typeof v === "object") {
            const old: Record<string, unknown> = {};
            const style: Record<string, any> = { ...(node.style ?? {}) };
            for (const [p, val] of Object.entries(v)) {
              old[p] = style[p] ?? null;
              if (val === null) delete style[p]; else style[p] = val;
            }
            back.style = old;
            node.style = style;
          } else {
            back[k] = structuredClone((node as any)[k]) ?? null;
            if (v === null) delete (node as any)[k]; else (node as any)[k] = structuredClone(v);
          }
        }
        inverse.unshift({ op: "update", id: op.id, set: back as any });
        break;
      }
      case "move": {
        const f = need(op.id);
        let inside = false;
        if (op.parent) walkNodes([f.node], (n) => { if (n.id === op.parent) inside = true; });
        if (inside) throw new CanvasError("A node cannot be moved inside itself.");
        f.list.splice(f.index, 1);
        const list = listOf(op.parent);
        list.splice(op.index ?? list.length, 0, f.node);
        inverse.unshift({ op: "move", id: op.id, parent: f.parent?.id, index: f.index });
        break;
      }
      case "doc": {
        inverse.unshift({ op: "doc", set: { name: doc.name, allowedOrigins: doc.allowedOrigins } });
        Object.assign(doc, op.set);
        break;
      }
      default:
        throw new CanvasError(`Unknown edit "${String((op as any).op)}".`);
    }
  }
  validateCanvas(doc);
  return { doc, inverse };
}

/** Expand an instance into its source nodes with overrides applied. */
export function resolveInstance(doc: CanvasDoc, inst: CanvasNode, depth = 0): CanvasNode[] {
  const src = inst.ref ? findNode(doc, inst.ref)?.node : null;
  if (!src || depth > 8) return [];
  const clone = structuredClone(src);
  walkNodes([clone], (n) => {
    const o = inst.overrides?.[n.id];
    if (o) {
      if (o.text !== undefined) n.text = o.text;
      if (o.hidden !== undefined) n.hidden = o.hidden;
      if (o.style) n.style = { ...n.style, ...o.style };
    }
    n.id = `${inst.id}/${n.id}`;
  });
  return clone.children ?? [clone];
}
