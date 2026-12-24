/** Find the same element again on another copy of the site, or after a change. */
import type { CommentAnchor } from "../../companion/src/comments-model";

type Print = NonNullable<CommentAnchor["fingerprint"]>;
const words = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 120);

/** Text inside form fields and masked areas is never recorded. */
function safeText(el: Element): string {
  if (el.closest("[data-chromo-mask]") || el.querySelector("[data-chromo-mask]")) return "";
  if (el.matches("input, textarea, select") || (el as HTMLElement).isContentEditable) return "";
  return words(el.textContent ?? "");
}

export function fingerprint(el: Element): Print {
  return {
    tag: el.localName, text: safeText(el),
    classes: [...el.classList].filter((c) => !c.startsWith("__pd-")).slice(0, 20),
    role: el.getAttribute("role") ?? undefined, id: el.id || undefined,
  };
}

function score(el: Element, p: Print): number {
  if (el.localName !== p.tag) return 0;
  let got = 1, max = 1;
  if (p.id) { max += 3; if (el.id === p.id) got += 3; }
  if (p.role) { max += 1; if (el.getAttribute("role") === p.role) got += 1; }
  if (p.text) {
    max += 4;
    const t = safeText(el);
    if (t === p.text) got += 4;
    else if (t && (t.startsWith(p.text.slice(0, 24)) || p.text.startsWith(t.slice(0, 24)))) got += 2;
  }
  if (p.classes.length) { max += 3; got += (3 * p.classes.filter((c) => el.classList.contains(c)).length) / p.classes.length; }
  return got / max;
}

/** Null means it moved or is gone. A wrong pin is worse than none. */
export function locate(doc: Document, a: Pick<CommentAnchor, "selector" | "fingerprint">): Element | null {
  let first: Element | null = null;
  try { first = a.selector ? doc.querySelector(a.selector) : null; } catch { /* selector from another tool */ }
  if (!a.fingerprint) return first;
  if (first && score(first, a.fingerprint) >= 0.6) return first;
  let best: Element | null = null, top = 0, tie = false;
  for (const el of doc.getElementsByTagName(a.fingerprint.tag || "*")) {
    const s = score(el, a.fingerprint);
    if (s > top) { top = s; best = el; tie = false; } else if (s === top) tie = true;
  }
  return top >= 0.75 && !tie ? best : null;
}
