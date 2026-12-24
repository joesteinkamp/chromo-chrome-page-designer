/** Source places that take a moment to find. */
import { fingerprint, locate } from "../shared/fingerprint";
import { resolveFrame } from "../shared/sourcemap";
import type { ElementData } from "../shared/types";
import { isLocalUrl } from "../shared/urls";

type Info = NonNullable<ElementData["componentInfo"]>;

let copy: { url: string; at: number; doc: Promise<Document | null> } | null = null;
/** The page as the server sends it. Astro's toolbar removes its source hints once loaded. */
function served(): Promise<Document | null> {
  if (copy?.url !== location.href || Date.now() - copy.at > 3000) {
    copy = { url: location.href, at: Date.now(), doc: fetch(location.href, { headers: { accept: "text/html" }, signal: AbortSignal.timeout(4000) })
      .then(async (r) => (r.ok ? new DOMParser().parseFromString(await r.text(), "text/html") : null)).catch(() => null) };
  }
  return copy.doc;
}
function samePlace(doc: Document, el: Element): Element | null {
  const steps: Array<[string, number]> = [];
  for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
    let i = 0;
    for (let p = e.previousElementSibling; p; p = p.previousElementSibling) if (p.localName === e.localName) i++;
    steps.unshift([e.localName, i]);
  }
  let at: Element | undefined = doc.body;
  for (const [tag, i] of steps) { at = [...(at?.children ?? [])].filter((c) => c.localName === tag)[i]; if (!at) return null; }
  return at ?? null;
}
async function astro(el: Element): Promise<Partial<Info> | null> {
  if (!isLocalUrl(location.href) || !document.querySelector("astro-dev-toolbar")) return null;
  const doc = await served();
  if (!doc) return null;
  const print = fingerprint(el), there = samePlace(doc, el);
  const twin = there && fingerprint(there).text === print.text ? there : locate(doc, { fingerprint: print });
  const host = twin?.closest("[data-astro-source-file]");
  const file = host?.getAttribute("data-astro-source-file");
  if (!file) return null;
  const name = file.match(/([^\\/]+)\.\w+$/)?.[1] ?? null;
  return { framework: "astro", componentName: name, componentHierarchy: name ? [name] : [], sourceFile: file, sourceLine: parseInt(host!.getAttribute("data-astro-source-loc") ?? "", 10) || null };
}

/** What to add to the component info, or null when there is nothing more to learn. */
export async function resolveSource(el: Element, info: Info | undefined): Promise<Partial<Info> | null> {
  if (info?.sourceFrame) {
    const src = await resolveFrame(info.sourceFrame).catch(() => null);
    return src ? { sourceFile: src.file, sourceLine: src.line, sourceFrame: undefined } : null;
  }
  return info?.framework ? null : astro(el).catch(() => null);
}
