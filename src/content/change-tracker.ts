/**
 * Change tracker — records all edits made during a session.
 * Provides undo/redo support and serialization for export.
 */

import { generateSelector, IFRAME_SELECTOR_SEP } from "../shared/selector";
import { detectTailwind, suggestTailwindClass, findReplacedTailwindClass } from "./tailwind-detect";
import { findMatchingToken, setTokenOverride, rememberInline, restoreInline, forgetInline } from "./style-bridge";
import { applyComponentProp } from "./framework-detect";
import type {
  Change,
  StyleChange,
  TextChange,
  MoveChange,
  ResizeChange,
  ImageChange,
  DeleteChange,
  HideChange,
  WrapChange,
  DuplicateChange,
  CommentChange,
  PropChange,
  TokenChange,
} from "../shared/types";

let changes: Change[] = [];
let redoStack: Change[] = [];
let nextId = 1;
let currentBatchId: string | null = null;
/** Counter for numbering comment pins across the session. Does not decrement on delete — keeps references stable. */
let nextCommentNumber = 1;
/** Listeners notified whenever the comment list changes (create/update/delete) — used by the overlay to sync pin markers. */
type CommentsListener = (comments: CommentChange[]) => void;
const commentsListeners = new Set<CommentsListener>();
const selectorCache = new WeakMap<Element, string>();
/** Direct element references for move changes — selectors are unreliable after DOM reorder */
const moveElementRefs = new Map<string, Element>();
/** Direct references to duplicate/paste clones — their selectors go stale if the clone is later moved */
const duplicateElementRefs = new Map<string, Element>();

/** Start a batch — all changes recorded until endBatch share a batchId */
export function startBatch(): string {
  currentBatchId = `batch_${nextId++}_${Date.now()}`;
  return currentBatchId;
}

/** End the current batch */
export function endBatch(): void {
  currentBatchId = null;
}

/** Get or compute a cached CSS selector for an element */
function getSelector(element: Element): string {
  let sel = selectorCache.get(element);
  if (!sel) {
    sel = generateSelector(element);
    selectorCache.set(element, sel);
  }
  return sel;
}

function makeId(): string {
  return `ch_${nextId++}_${Date.now()}`;
}

/** Fields shared by every recorded change. The viewport stamp lets the export
 *  scope narrow-viewport edits to responsive breakpoints. */
function makeBase(): { id: string; timestamp: number; viewport: number } {
  return { id: makeId(), timestamp: Date.now(), viewport: window.innerWidth };
}

/**
 * Bucket a viewport width into mobile / tablet / desktop for coalescing.
 * Exact-width comparison would split coalescing on any 1px window or panel
 * resize; what matters is whether two edits target different breakpoints.
 */
function viewportBucket(width: number | undefined): number {
  if (width === undefined) return 2;
  if (width < 640) return 0;
  if (width < 1024) return 1;
  return 2;
}

// --- Record changes ---

/**
 * Compute source-aware hints for a style change: the Tailwind utility the new
 * value maps to (and which existing class it replaces), and any page design
 * token whose value matches. These travel with the change into the export so
 * the AI agent can edit the codebase in its own vocabulary.
 */
function computeStyleHints(
  element: Element,
  property: string,
  to: string
): Pick<StyleChange, "tailwindAdd" | "tailwindRemove" | "matchedToken"> {
  const hints: Pick<StyleChange, "tailwindAdd" | "tailwindRemove" | "matchedToken"> = {};
  try {
    if (detectTailwind()) {
      const add = suggestTailwindClass(property, to);
      if (add) {
        hints.tailwindAdd = add;
        const remove = findReplacedTailwindClass(element, property);
        if (remove && remove !== add) hints.tailwindRemove = remove;
      }
    }
  } catch { /* hint computation must never break recording */ }
  try {
    const token = findMatchingToken(element, to);
    if (token) hints.matchedToken = token;
  } catch { /* ditto */ }
  return hints;
}

export function recordStyleChange(
  element: Element,
  property: string,
  from: string,
  to: string
): Change {
  const selector = getSelector(element);

  // Coalesce: if the last change is for the same element+property, update it.
  // Only within the same batch context — coalescing a batched change into an
  // unbatched one (or across batches) would let a single undo split a gesture.
  const existing = findExisting(selector, "style", property);
  if (
    existing &&
    existing.type === "style" &&
    (existing.batchId ?? null) === currentBatchId
  ) {
    existing.to = to;
    existing.timestamp = Date.now();
    // If we've gone back to the original value, remove the change entirely —
    // before paying for hint recomputation the discarded record won't use.
    if (existing.from === to) {
      changes.splice(changes.indexOf(existing), 1);
      broadcastChanges();
      return existing;
    }
    existing.description = `Changed ${property} from "${truncate(existing.from)}" to "${truncate(to)}"`;
    const hints = computeStyleHints(element, property, to);
    existing.tailwindAdd = hints.tailwindAdd;
    existing.tailwindRemove = hints.tailwindRemove;
    existing.matchedToken = hints.matchedToken;
    broadcastChanges();
    return existing;
  }

  const change: StyleChange = {
    ...makeBase(),
    selector,
    description: `Changed ${property} from "${truncate(from)}" to "${truncate(to)}"`,
    type: "style",
    property,
    from,
    to,
    ...computeStyleHints(element, property, to),
    ...(currentBatchId ? { batchId: currentBatchId } : {}),
  };
  changes.push(change);
  redoStack = [];
  broadcastChanges();
  return change;
}

export function recordTextChange(
  element: Element,
  from: string,
  to: string
): Change {
  const selector = getSelector(element);

  // Coalesce: if there's already a text change for this element, update it
  const existing = findExisting(selector, "text");
  if (existing && existing.type === "text") {
    existing.to = to;
    existing.timestamp = Date.now();
    existing.description = `Changed text from "${truncate(existing.from, 30)}" to "${truncate(to, 30)}"`;
    if (existing.from === to) {
      changes.splice(changes.indexOf(existing), 1);
    }
    broadcastChanges();
    return existing;
  }

  const change: TextChange = {
    ...makeBase(),
    selector,
    description: `Changed text from "${truncate(from, 30)}" to "${truncate(to, 30)}"`,
    type: "text",
    from,
    to,
  };
  changes.push(change);
  redoStack = [];
  broadcastChanges();
  return change;
}

export function recordMoveChange(
  element: Element,
  fromParent: string,
  fromIndex: number,
  toParent: string,
  toIndex: number
): Change {
  // Invalidate cached selector — element has moved so position-based selectors are stale
  selectorCache.delete(element);
  const selector = getSelector(element);
  const change: MoveChange = {
    ...makeBase(),
    selector,
    description: `Moved element from position ${fromIndex} to ${toIndex}`,
    type: "move",
    fromParent,
    fromIndex,
    toParent,
    toIndex,
    ...(currentBatchId ? { batchId: currentBatchId } : {}),
  };
  // Store direct element reference so undo/redo can find it regardless of selector validity
  moveElementRefs.set(change.id, element);
  changes.push(change);
  redoStack = [];
  broadcastChanges();
  return change;
}

export function recordResizeChange(
  element: Element,
  from: { width: string; height: string },
  to: { width: string; height: string }
): Change {
  const selector = getSelector(element);

  // Coalesce: update existing resize for same element
  const existing = findExisting(selector, "resize");
  if (existing && existing.type === "resize") {
    existing.to = to;
    existing.timestamp = Date.now();
    existing.description = `Resized from ${existing.from.width}×${existing.from.height} to ${to.width}×${to.height}`;
    if (existing.from.width === to.width && existing.from.height === to.height) {
      changes.splice(changes.indexOf(existing), 1);
    }
    broadcastChanges();
    return existing;
  }

  const change: ResizeChange = {
    ...makeBase(),
    selector,
    description: `Resized from ${from.width}×${from.height} to ${to.width}×${to.height}`,
    type: "resize",
    from,
    to,
  };
  changes.push(change);
  redoStack = [];
  broadcastChanges();
  return change;
}

export function recordImageChange(
  element: Element,
  from: string,
  to: string
): Change {
  const selector = getSelector(element);
  const change: ImageChange = {
    ...makeBase(),
    selector,
    description: `Replaced image source`,
    type: "image",
    from,
    to,
  };
  changes.push(change);
  redoStack = [];
  broadcastChanges();
  return change;
}

export function recordDeleteChange(
  element: Element,
  parentSelector: string,
  index: number
): Change {
  const selector = getSelector(element);
  const change: DeleteChange = {
    ...makeBase(),
    selector,
    description: `Deleted ${element.tagName.toLowerCase()} element`,
    type: "delete",
    html: element.outerHTML,
    parentSelector,
    index,
  };
  changes.push(change);
  redoStack = [];
  broadcastChanges();
  return change;
}

export function recordHideChange(
  element: Element,
  previousDisplay: string
): Change {
  const selector = getSelector(element);
  const change: HideChange = {
    ...makeBase(),
    selector,
    description: `Hidden ${element.tagName.toLowerCase()} element`,
    type: "hide",
    previousDisplay,
  };
  changes.push(change);
  redoStack = [];
  broadcastChanges();
  return change;
}

export function recordWrapChange(
  element: Element,
  wrapper: Element
): Change {
  const selector = getSelector(element);
  const wrapperSelector = getSelector(wrapper);
  const change: WrapChange = {
    ...makeBase(),
    selector,
    description: `Wrapped ${element.tagName.toLowerCase()} in a group`,
    type: "wrap",
    wrapperSelector,
  };
  changes.push(change);
  redoStack = [];
  broadcastChanges();
  return change;
}

export function recordCommentChange(
  element: Element,
  text: string
): CommentChange {
  const selector = getSelector(element);
  const number = nextCommentNumber++;
  const change: CommentChange = {
    ...makeBase(),
    selector,
    description: `Comment #${number}: "${truncate(text, 60)}"`,
    type: "comment",
    text,
    number,
  };
  changes.push(change);
  redoStack = [];
  broadcastChanges();
  notifyCommentsChanged();
  return change;
}

export function updateCommentChange(id: string, text: string): boolean {
  const change = changes.find((c) => c.id === id);
  if (!change || change.type !== "comment") return false;
  change.text = text;
  change.timestamp = Date.now();
  change.description = `Comment #${change.number}: "${truncate(text, 60)}"`;
  broadcastChanges();
  notifyCommentsChanged();
  return true;
}

export function deleteCommentChange(id: string): boolean {
  const index = changes.findIndex((c) => c.id === id && c.type === "comment");
  if (index === -1) return false;
  changes.splice(index, 1);
  broadcastChanges();
  notifyCommentsChanged();
  return true;
}

export function getComments(): CommentChange[] {
  return changes.filter((c): c is CommentChange => c.type === "comment");
}

export function subscribeComments(listener: CommentsListener): () => void {
  commentsListeners.add(listener);
  return () => commentsListeners.delete(listener);
}

function notifyCommentsChanged(): void {
  const comments = getComments();
  for (const l of commentsListeners) {
    try {
      l(comments);
    } catch {
      /* ignore */
    }
  }
}

export function recordPropChange(
  element: Element,
  framework: "react" | "vue" | "svelte",
  componentName: string,
  propName: string,
  from: string | number | boolean | null,
  fromType: "string" | "number" | "boolean" | "null",
  to: string | number | boolean | null,
  toType: "string" | "number" | "boolean" | "null"
): Change {
  const selector = getSelector(element);

  // Coalesce repeated edits of the same prop on the same component. Searched
  // by propName (not just last prop change) so interleaved edits of different
  // props still coalesce per-prop.
  for (let i = changes.length - 1; i >= 0; i--) {
    const c = changes[i];
    if (c.type !== "prop" || c.selector !== selector || c.propName !== propName) continue;
    c.to = to;
    c.toType = toType;
    c.timestamp = Date.now();
    c.description = `Changed <${componentName}> prop ${propName} to ${JSON.stringify(to)}`;
    if (c.from === to) {
      changes.splice(i, 1);
    }
    broadcastChanges();
    return c;
  }

  const change: PropChange = {
    ...makeBase(),
    selector,
    description: `Changed <${componentName}> prop ${propName} to ${JSON.stringify(to)}`,
    type: "prop",
    framework,
    componentName,
    propName,
    from,
    fromType,
    to,
    toType,
  };
  changes.push(change);
  redoStack = [];
  broadcastChanges();
  return change;
}

export function recordTokenChange(
  name: string,
  from: string,
  to: string
): Change {
  // Coalesce repeated edits of the same token
  for (let i = changes.length - 1; i >= 0; i--) {
    const c = changes[i];
    if (c.type === "token" && c.name === name) {
      c.to = to;
      c.timestamp = Date.now();
      c.description = `Changed design token ${name} from "${truncate(c.from)}" to "${truncate(to)}"`;
      if (c.from === to) {
        changes.splice(i, 1);
      }
      broadcastChanges();
      return c;
    }
  }

  const change: TokenChange = {
    ...makeBase(),
    selector: ":root",
    description: `Changed design token ${name} from "${truncate(from)}" to "${truncate(to)}"`,
    type: "token",
    name,
    from,
    to,
  };
  changes.push(change);
  redoStack = [];
  broadcastChanges();
  return change;
}

export function recordDuplicateChange(
  original: Element,
  clone: Element,
  insertTarget?: Element,
  insertMode: "after" | "append" = "after"
): Change {
  const selector = getSelector(original);
  const cloneSelector = getSelector(clone);
  const change: DuplicateChange = {
    ...makeBase(),
    selector,
    description:
      insertMode === "append" && insertTarget
        ? `Pasted ${original.tagName.toLowerCase()} into ${insertTarget.tagName.toLowerCase()}`
        : `Duplicated ${original.tagName.toLowerCase()} element`,
    type: "duplicate",
    cloneSelector,
    ...(insertTarget && insertTarget !== original
      ? { targetSelector: getSelector(insertTarget) }
      : {}),
    ...(insertMode === "append" ? { insertMode } : {}),
    ...(currentBatchId ? { batchId: currentBatchId } : {}),
  };
  // Keep a direct reference — the clone's selector goes stale if it's moved
  // later in the same gesture (alt-drag reorder) or the DOM shifts around it.
  duplicateElementRefs.set(change.id, clone);
  changes.push(change);
  redoStack = [];
  broadcastChanges();
  return change;
}

// --- Undo ---

export function undoChange(changeId: string): boolean {
  const index = changes.findIndex((c) => c.id === changeId);
  if (index === -1) return false;

  const change = changes[index];
  const applied = applyUndo(change);
  if (!applied) return false;

  changes.splice(index, 1);
  redoStack.push(change);
  broadcastChanges();
  if (change.type === "comment") notifyCommentsChanged();
  return true;
}

/** Undo the most recent change (or entire batch if batched) */
export function undoLast(): boolean {
  if (changes.length === 0) return false;
  const last = changes[changes.length - 1];

  // If the last change has a batchId, undo all changes in that batch
  if (last.batchId) {
    const batchId = last.batchId;
    const batchChanges = changes.filter((c) => c.batchId === batchId);
    let success = false;
    for (const c of [...batchChanges].reverse()) {
      if (undoChange(c.id)) success = true;
    }
    return success;
  }

  return undoChange(last.id);
}

export function undoAll(): void {
  const toUndo = [...changes].reverse();
  for (const change of toUndo) {
    undoChange(change.id);
  }
}

// --- Redo ---

export function redoLast(): boolean {
  if (redoStack.length === 0) return false;
  const change = redoStack.pop()!;
  const applied = applyRedo(change);
  if (!applied) return false;

  changes.push(change);
  broadcastChanges();
  if (change.type === "comment") notifyCommentsChanged();
  return true;
}

function applyUndo(change: Change): boolean {
  const element = resolveSelector(change.selector);

  switch (change.type) {
    case "style":
      if (!element || !(element instanceof HTMLElement)) return false;
      // The last change to this property goes back to how the page had it.
      if (!changes.some((c) => c !== change && c.type === "style" && c.selector === change.selector && c.property === change.property) && restoreInline(element, change.property)) return true;
      if (change.from) {
        element.style.setProperty(change.property, change.from, "important");
      } else {
        element.style.removeProperty(change.property);
      }
      return true;

    case "text":
      if (!element || !(element instanceof HTMLElement)) return false;
      element.textContent = change.from;
      return true;

    case "resize":
      if (!element || !(element instanceof HTMLElement)) return false;
      for (const side of ["width", "height"] as const) {
        const earlier = changes.some((c) => c !== change && c.selector === change.selector && (c.type === "resize" || (c.type === "style" && c.property === side)));
        if (earlier || !restoreInline(element, side)) element.style.setProperty(side, change.from[side], "important");
      }
      return true;

    case "image":
      if (!element || !(element instanceof HTMLElement)) return false;
      if (element.tagName.toLowerCase() === "img") {
        (element as HTMLImageElement).src = change.from;
      } else {
        element.style.setProperty(
          "background-image",
          `url(${change.from})`,
          "important"
        );
      }
      return true;

    case "move": {
      const moveEl = moveElementRefs.get(change.id) ?? element;
      if (!moveEl) return false;
      const origParent = resolveSelector(change.fromParent);
      if (origParent) {
        // Exclude the element itself before indexing — its current position in
        // the DOM would otherwise shift the indices when it sits before the
        // target slot (e.g. undoing a "move backward" operation).
        const children = Array.from(origParent.children).filter(c => c !== moveEl);
        const refNode = children[change.fromIndex] ?? null;
        origParent.insertBefore(moveEl, refNode);
        // Update selector to reflect restored position
        selectorCache.delete(moveEl);
        change.selector = generateSelector(moveEl);
        selectorCache.set(moveEl, change.selector);
      }
      return true;
    }

    case "delete": {
      // Restore deleted element
      const parent = resolveSelector(change.parentSelector);
      if (!parent) return false;
      const temp = document.createElement("div");
      temp.innerHTML = change.html;
      const restored = temp.firstElementChild;
      if (!restored) return false;
      const children = Array.from(parent.children);
      const refNode = children[change.index] || null;
      parent.insertBefore(restored, refNode);
      return true;
    }

    case "hide": {
      // SVG elements can be hidden too (layers-pane eye) — both have .style
      if (!element || !(element instanceof HTMLElement || element instanceof SVGElement)) return false;
      if (restoreInline(element, "display")) return true;
      if (change.previousDisplay && change.previousDisplay !== "none") {
        element.style.setProperty("display", change.previousDisplay, "important");
      } else {
        element.style.removeProperty("display");
      }
      return true;
    }

    case "wrap": {
      // Undo: unwrap the element from its wrapper
      const wrapper = resolveSelector(change.wrapperSelector);
      if (!wrapper) return false;
      const parent = wrapper.parentElement;
      if (!parent) return false;
      while (wrapper.firstChild) {
        parent.insertBefore(wrapper.firstChild, wrapper);
      }
      wrapper.remove();
      return true;
    }

    case "duplicate": {
      // Undo: remove the cloned element — prefer the live reference, since
      // the clone's selector goes stale if it was moved after duplication.
      const clone =
        duplicateElementRefs.get(change.id) ??
        resolveSelector(change.cloneSelector);
      if (clone) clone.remove();
      return true;
    }

    case "comment": {
      // No DOM change to revert — the comment pin will disappear when the
      // change is removed from the list and commentsListeners are notified.
      return true;
    }

    case "prop": {
      if (!element) return false;
      return applyComponentProp(
        element, change.framework, change.componentName,
        change.propName, change.from, change.fromType
      );
    }

    case "token": {
      // Restore the recorded `from` value rather than clearing the override:
      // after CLEAR_CHANGES (send-to-agent), overrides outlive the change
      // list, so `from` may itself be an earlier override — clearing would
      // snap past it to the pre-session value.
      setTokenOverride(change.name, change.from || null);
      return true;
    }
  }
}

function applyRedo(change: Change): boolean {
  const element = resolveSelector(change.selector);

  switch (change.type) {
    case "style":
      if (!element || !(element instanceof HTMLElement)) return false;
      rememberInline(element, change.property);
      element.style.setProperty(change.property, change.to, "important");
      return true;

    case "text":
      if (!element || !(element instanceof HTMLElement)) return false;
      element.textContent = change.to;
      return true;

    case "resize":
      if (!element || !(element instanceof HTMLElement)) return false;
      rememberInline(element, "width");
      rememberInline(element, "height");
      element.style.setProperty("width", change.to.width, "important");
      element.style.setProperty("height", change.to.height, "important");
      return true;

    case "image":
      if (!element || !(element instanceof HTMLElement)) return false;
      if (element.tagName.toLowerCase() === "img") {
        (element as HTMLImageElement).src = change.to;
      } else {
        element.style.setProperty(
          "background-image",
          `url(${change.to})`,
          "important"
        );
      }
      return true;

    case "move": {
      const moveEl = moveElementRefs.get(change.id) ?? element;
      if (!moveEl) return false;
      const newParent = resolveSelector(change.toParent);
      if (newParent) {
        // Exclude the element itself before indexing — its current position in
        // the DOM would otherwise shift the indices when it sits before the
        // target slot (e.g. redoing a "move forward" operation).
        const children = Array.from(newParent.children).filter(c => c !== moveEl);
        const refNode = children[change.toIndex] ?? null;
        newParent.insertBefore(moveEl, refNode);
        // Update selector to reflect new position
        selectorCache.delete(moveEl);
        change.selector = generateSelector(moveEl);
        selectorCache.set(moveEl, change.selector);
      }
      return true;
    }

    case "delete": {
      const el = resolveSelector(change.selector);
      if (el) el.remove();
      return true;
    }

    case "hide": {
      if (!element || !(element instanceof HTMLElement || element instanceof SVGElement)) return false;
      rememberInline(element, "display");
      element.style.setProperty("display", "none", "important");
      return true;
    }

    case "wrap": {
      // Redo: re-wrap the element
      if (!element) return false;
      const parent = element.parentElement;
      if (!parent) return false;
      const wrapper = document.createElement("div");
      wrapper.classList.add("__pd-group");
      parent.insertBefore(wrapper, element);
      wrapper.appendChild(element);
      return true;
    }

    case "duplicate": {
      // Redo: re-clone the original at the recorded insertion point
      // (after the original for duplicates, at the paste target for pastes).
      if (!element) return false;
      const anchor =
        (change.targetSelector && resolveSelector(change.targetSelector)) ||
        element;
      const clone = element.cloneNode(true) as Element;
      if (change.insertMode === "append") {
        anchor.appendChild(clone);
      } else {
        anchor.after(clone);
      }
      duplicateElementRefs.set(change.id, clone);
      selectorCache.delete(clone);
      change.cloneSelector = generateSelector(clone);
      return true;
    }

    case "comment": {
      // Same as undo — the pin will re-appear via commentsListeners.
      return true;
    }

    case "prop": {
      if (!element) return false;
      return applyComponentProp(
        element, change.framework, change.componentName,
        change.propName, change.to, change.toType
      );
    }

    case "token": {
      setTokenOverride(change.name, change.to);
      return true;
    }
  }
}

/** Alias for redoLast — kept for backward compatibility */
export const redoChange = redoLast;

// --- Query ---

export function getChanges(): Change[] {
  return [...changes];
}

export function canRedo(): boolean {
  return redoStack.length > 0;
}

/** Timestamp of the most recent recorded change, or 0 if none. */
export function lastChangeTimestamp(): number {
  return changes.length > 0 ? changes[changes.length - 1].timestamp : 0;
}

/** Timestamp of the most recent entry on the redo stack, or 0 if none. */
export function lastRedoChangeTimestamp(): number {
  return redoStack.length > 0 ? redoStack[redoStack.length - 1].timestamp : 0;
}

export function clearChanges(): void {
  changes = [];
  redoStack = [];
  moveElementRefs.clear();
  forgetInline();
  nextCommentNumber = 1;
  broadcastChanges();
  notifyCommentsChanged();
}

/** Load changes from storage (for persistence replay) */
export function replayChanges(
  savedChanges: Change[]
): { applied: number; failed: number } {
  let applied = 0;
  let failed = 0;

  let hasComment = false;
  for (const change of savedChanges) {
    // Comments have no DOM effect — restore even if the element is gone.
    if (change.type === "comment") {
      const replayed = {
        ...change,
        id: makeId(),
        timestamp: Date.now(),
      };
      changes.push(replayed);
      nextCommentNumber = Math.max(nextCommentNumber, change.number + 1);
      applied++;
      hasComment = true;
      continue;
    }

    const element = resolveSelector(change.selector);
    if (!element || !(element instanceof HTMLElement)) {
      failed++;
      continue;
    }

    try {
      switch (change.type) {
        case "style":
          element.style.setProperty(change.property, change.to, "important");
          break;
        case "text":
          element.textContent = change.to;
          break;
        case "resize":
          element.style.setProperty("width", change.to.width, "important");
          element.style.setProperty("height", change.to.height, "important");
          break;
        case "image":
          if (element.tagName.toLowerCase() === "img") {
            (element as HTMLImageElement).src = change.to;
          }
          break;
        case "move": {
          const newParent = resolveSelector(change.toParent);
          if (newParent) {
            const children = Array.from(newParent.children);
            const refNode = children[change.toIndex] || null;
            newParent.insertBefore(element, refNode);
          }
          break;
        }
        case "hide":
          element.style.setProperty("display", "none", "important");
          break;
        case "token":
          setTokenOverride(change.name, change.to);
          break;
        case "prop":
          if (!applyComponentProp(
            element, change.framework, change.componentName,
            change.propName, change.to, change.toType
          )) {
            failed++;
            continue;
          }
          break;
        case "duplicate": {
          const anchor =
            (change.targetSelector && resolveSelector(change.targetSelector)) ||
            element;
          const replayClone = element.cloneNode(true) as Element;
          if (change.insertMode === "append") {
            anchor.appendChild(replayClone);
          } else {
            anchor.after(replayClone);
          }
          break;
        }
      }
      // Re-record in local state
      changes.push({ ...change, id: makeId(), timestamp: Date.now() });
      applied++;
    } catch {
      failed++;
    }
  }

  if (applied > 0) broadcastChanges();
  if (hasComment) notifyCommentsChanged();
  return { applied, failed };
}

// --- Helpers ---

/**
 * Find an existing change for the same element+type+property.
 * Used to coalesce repeated edits (e.g. adjusting border-radius with a slider)
 * into a single change that records original → final value.
 */
function findExisting(
  selector: string,
  type: Change["type"],
  property?: string
): Change | undefined {
  for (let i = changes.length - 1; i >= 0; i--) {
    const c = changes[i];
    if (c.selector === selector && c.type === type) {
      // Don't coalesce edits made at a different viewport breakpoint — a
      // mobile tweak and a desktop tweak of the same property are distinct
      // changes that export to different breakpoints.
      if (viewportBucket(c.viewport) !== viewportBucket(window.innerWidth)) continue;
      if (type === "style" && property) {
        if (c.type === "style" && c.property === property) return c;
      } else {
        return c;
      }
    }
  }
  return undefined;
}

/**
 * Resolve a selector that may include an iframe prefix (>>>).
 * When running inside an iframe, strips the iframe path and queries locally.
 * When running in the top frame, tries to traverse into iframes if needed.
 */
function resolveSelector(selector: string): Element | null {
  if (!selector.includes(IFRAME_SELECTOR_SEP)) {
    return document.querySelector(selector);
  }

  const parts = selector.split(IFRAME_SELECTOR_SEP);
  const localSelector = parts.pop()!;

  // If we're inside an iframe, just use the local part
  if (window !== window.top) {
    return document.querySelector(localSelector);
  }

  // In the top frame, traverse through iframes
  let currentDoc: Document = document;
  for (const iframeSel of parts) {
    const iframe = currentDoc.querySelector(iframeSel) as HTMLIFrameElement | null;
    if (!iframe) return null;
    try {
      currentDoc = iframe.contentDocument!;
      if (!currentDoc) return null;
    } catch {
      // Cross-origin iframe — can't access
      return null;
    }
  }
  return currentDoc.querySelector(localSelector);
}

function truncate(s: string, max = 20): string {
  if (s.length <= max) return s;
  return s.slice(0, max) + "\u2026";
}

function broadcastChanges(): void {
  try {
    if (!chrome.runtime?.id) return;
    chrome.runtime.sendMessage({
      type: "CHANGES_RESPONSE",
      changes: getChanges(),
      canRedo: canRedo(),
    }).catch(() => {});
  } catch {
    // Extension context may be invalidated
  }
}
