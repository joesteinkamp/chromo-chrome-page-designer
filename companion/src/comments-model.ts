/**
 * Comments are append-only events, one file each, so people never overwrite
 * one another. Shared by the companion and the extension.
 */
export interface CommentAnchor {
  /** Path only: query strings can hold customer data */
  path: string;
  viewport: { width: number; height: number };
  /** Deployed commit, from chromo.json */
  version?: string;
  selector?: string;
  /** Position within the element, 0..1 */
  offset: { x: number; y: number };
  fingerprint?: { tag: string; text: string; classes: string[]; role?: string; id?: string };
  /** Pinned to a canvas node instead of a page element */
  canvas?: { file: string; node: string };
}

export type CommentEvent = { id: string; thread: string; at: string; author: string } & (
  | { kind: "comment"; text: string; anchor: CommentAnchor }
  | { kind: "reply"; text: string }
  | { kind: "resolve"; ref?: string }
  | { kind: "reopen" }
  | { kind: "delete"; target: string }
);

export interface CommentThread {
  id: string;
  anchor: CommentAnchor;
  resolved: boolean;
  resolvedRef?: string;
  messages: Array<{ id: string; author: string; at: string; text: string }>;
}

export interface CommentsFile { chromoComments: 1; site?: string; events: CommentEvent[] }

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Accept only well-formed events. Input comes from other people. */
export function parseEvent(v: any): CommentEvent | null {
  if (!v || typeof v !== "object" || !ID.test(v.id) || !ID.test(v.thread)) return null;
  if (typeof v.at !== "string" || Number.isNaN(Date.parse(v.at))) return null;
  const base = { id: v.id, thread: v.thread, at: v.at, author: String(v.author ?? "Unknown").slice(0, 120) };
  const text = typeof v.text === "string" ? v.text.slice(0, 10_000) : null;
  switch (v.kind) {
    case "comment": {
      const a = v.anchor;
      if (text === null || !a || typeof a.path !== "string") return null;
      const num = (n: unknown, d: number) => (Number.isFinite(n) ? (n as number) : d);
      const f = a.fingerprint;
      return {
        ...base, kind: "comment", text,
        anchor: {
          path: a.path.replace(/[?#].*$/, "").slice(0, 2000),
          viewport: { width: num(a.viewport?.width, 1280), height: num(a.viewport?.height, 800) },
          version: typeof a.version === "string" ? a.version.slice(0, 100) : undefined,
          selector: typeof a.selector === "string" ? a.selector.slice(0, 2000) : undefined,
          offset: { x: num(a.offset?.x, 0.5), y: num(a.offset?.y, 0.5) },
          fingerprint: f && typeof f === "object" ? {
            tag: String(f.tag ?? "").slice(0, 40), text: String(f.text ?? "").slice(0, 200),
            classes: Array.isArray(f.classes) ? f.classes.slice(0, 30).map(String) : [],
            role: f.role ? String(f.role).slice(0, 60) : undefined, id: f.id ? String(f.id).slice(0, 200) : undefined,
          } : undefined,
          canvas: a.canvas && typeof a.canvas.node === "string" ? { file: String(a.canvas.file ?? ""), node: a.canvas.node } : undefined,
        },
      };
    }
    case "reply": return text === null ? null : { ...base, kind: "reply", text };
    case "resolve": return { ...base, kind: "resolve", ref: typeof v.ref === "string" ? v.ref.slice(0, 200) : undefined };
    case "reopen": return { ...base, kind: "reopen" };
    case "delete": return ID.test(v.target) ? { ...base, kind: "delete", target: v.target } : null;
    default: return null;
  }
}

export function parseCommentsFile(text: string): CommentEvent[] {
  const v = JSON.parse(text);
  if (v?.chromoComments !== 1 || !Array.isArray(v.events)) throw new Error("This is not a Chromo comments file.");
  return v.events.map(parseEvent).filter((e: CommentEvent | null): e is CommentEvent => e !== null);
}

export function foldComments(events: CommentEvent[]): CommentThread[] {
  const sorted = [...new Map(events.map((e) => [e.id, e])).values()].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  const deleted = new Set(sorted.flatMap((e) => (e.kind === "delete" ? [e.target] : [])));
  const threads = new Map<string, CommentThread>();
  for (const e of sorted) {
    if (e.kind === "comment" && !deleted.has(e.id)) {
      threads.set(e.thread, { id: e.thread, anchor: e.anchor, resolved: false, messages: [{ id: e.id, author: e.author, at: e.at, text: e.text }] });
    }
  }
  for (const e of sorted) {
    const t = threads.get(e.thread);
    if (!t) continue;
    if (e.kind === "reply" && !deleted.has(e.id)) t.messages.push({ id: e.id, author: e.author, at: e.at, text: e.text });
    if (e.kind === "resolve") { t.resolved = true; t.resolvedRef = e.ref; }
    if (e.kind === "reopen") { t.resolved = false; t.resolvedRef = undefined; }
  }
  return [...threads.values()];
}
