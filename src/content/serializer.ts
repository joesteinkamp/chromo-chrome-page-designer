/**
 * Turns the live page into one self-contained, script-free HTML string that
 * looks the way the page looks now. Fields are masked here, in the page,
 * before anything is sent anywhere.
 */
import { app } from "../shared/app";
import { isLocalUrl } from "../shared/urls";
import type { PageSnapshot } from "../shared/snapshot";

const SOURCE_ATTRIBUTES = new Set(["data-source-loc", "data-astro-source-file", "data-astro-source-loc", "data-v-inspector", "data-inspector-relative-path", "data-inspector-line", "data-ng-source-location"]);

const ids = new WeakMap<Element, number>();
const byId = new Map<number, WeakRef<Element>>();
let nextId = 1;
export const session = Math.random().toString(36).slice(2);

function idOf(el: Element): number {
  let id = ids.get(el);
  if (!id) { id = nextId++; ids.set(el, id); byId.set(id, new WeakRef(el)); }
  return id;
}
/** The real element behind a snapshot element. */
export function elementById(id: number): Element | null {
  const el = byId.get(id)?.deref();
  return el?.isConnected ? el : null;
}

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const DROP = new Set(["script", "noscript", "meta", "base", "object", "embed", "track", "title", "template"]);
const MAX_ASSET = 4_000_000;
const MAX_TOTAL = 24_000_000;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const text = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** Fields that are never captured, on any site. */
export function isSecretField(el: Element): boolean {
  const type = (el.getAttribute("type") ?? "").toLowerCase();
  if (type === "password" || type === "hidden") return true;
  if (/\b(cc-[a-z-]+|one-time-code|current-password|new-password)\b/i.test(el.getAttribute("autocomplete") ?? "")) return true;
  const label = `${el.getAttribute("name") ?? ""} ${el.id} ${el.getAttribute("data-testid") ?? ""}`;
  return /card.?(num|no)|\bcc.?num|cvv|cvc|csc|ssn|social.?sec|passw|passcode|otp|one.?time|iban|routing.?num|account.?num|secret|token|api.?key/i.test(label);
}

class Assets {
  private map = new Map<string, Promise<string | null>>();
  private total = 0;
  tokens = new Map<string, string>();

  /** Reserve a placeholder now; the bytes are filled in at the end. */
  ref(url: string): string {
    if (!/^https?:|^blob:/.test(url)) return url;
    let token = this.tokens.get(url);
    if (!token) {
      token = `__PDASSET${this.tokens.size}_${Math.random().toString(36).slice(2, 8)}__`;
      this.tokens.set(url, token);
      this.map.set(url, this.load(url));
    }
    return token;
  }
  private async load(url: string): Promise<string | null> {
    // From inside the page first, so the visitor's own login applies.
    const local = await fetch(url, { credentials: url.startsWith(location.origin) ? "include" : "same-origin", signal: AbortSignal.timeout(6000) })
      .then((r) => (r.ok ? r.blob() : null), () => null);
    const data = local ? await toDataUrl(local) : url.startsWith("blob:") ? null
      : ((await app("asset.fetch", { url }).catch(() => null))?.dataUrl ?? null);
    if (!data || data.length > MAX_ASSET || this.total + data.length > MAX_TOTAL) return null;
    this.total += data.length;
    return data;
  }
  async fill(html: string): Promise<string> {
    const done = new Map<string, string>();
    await Promise.all([...this.tokens].map(async ([url, token]) => { done.set(token, (await this.map.get(url)!) ?? esc(url)); }));
    return html.replace(/__PDASSET\d+_[a-z0-9]+__/g, (t) => done.get(t) ?? "");
  }
}

function toDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => resolve(null);
    r.readAsDataURL(blob);
  });
}

export async function serializePage(): Promise<PageSnapshot> {
  const assets = new Assets();
  const vw = window.innerWidth, vh = window.innerHeight;
  const deployed = !isLocalUrl(location.href);
  const pendingCss = new Map<string, Promise<string>>();

  /**
   * The canvas shows full-height pages in a frame taller than the original
   * window, so viewport units are frozen to what they measured here.
   */
  const freeze = (css: string, base: string): string =>
    css.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)|(-?\d*\.?\d+)(d|s|l)?(vh|vb|vmin|vmax)\b/g, (m, a, b, c, n, _p, unit) => {
      if (n !== undefined) {
        const one = unit === "vmin" ? Math.min(vw, vh) : unit === "vmax" ? Math.max(vw, vh) : vh;
        return `${Math.round(Number(n) * one * 10) / 1000}px`;
      }
      const raw = a ?? b ?? c ?? "";
      if (!raw || raw.startsWith("#") || raw.startsWith("data:")) return m;
      try { return `url("${assets.ref(new URL(raw, base).href)}")`; } catch { return m; }
    });

  const rulesText = (rules: CSSRuleList, base: string): string => {
    let out = "";
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule) {
        const nested = (rule as any).cssRules?.length ? rulesText((rule as any).cssRules, base) : "";
        // Custom elements never register in the copy.
        const sel = rule.selectorText.replace(/:not\(:defined\)/g, ":not(*)").replace(/:defined/g, ":is(*)");
        out += `${sel}{${freeze(rule.style.cssText, base)}${nested}}\n`;
      } else if (rule instanceof CSSImportRule) {
        const sheet = rule.styleSheet;
        const inner = sheet ? sheetText(sheet, rule.href) : "";
        const media = rule.media?.mediaText;
        out += media ? `@media ${media}{${inner}}` : inner;
      } else if ("cssRules" in rule) {
        const head = rule.cssText.slice(0, rule.cssText.indexOf("{"));
        out += `${head}{${rulesText((rule as any).cssRules, base)}}\n`;
      } else if ("style" in rule) {
        const head = rule.cssText.slice(0, rule.cssText.indexOf("{"));
        out += `${head}{${freeze((rule as any).style.cssText, base)}}\n`;
      } else out += rule.cssText + "\n";
    }
    return out;
  };

  const sheetText = (sheet: CSSStyleSheet, href?: string | null): string => {
    const base = sheet.href ?? (href ? new URL(href, document.baseURI).href : document.baseURI);
    try { return rulesText(sheet.cssRules, base); }
    catch {
      // Another site's stylesheet: its rules are unreadable here, so fetch it.
      if (!sheet.href) return "";
      const token = `__PDCSS${pendingCss.size}__`;
      pendingCss.set(token, (async () => {
        const got = (await app("asset.fetch", { url: sheet.href! }).catch(() => null))?.dataUrl;
        const css = got ? await (await fetch(got)).text().catch(() => "") : "";
        const parsed = new CSSStyleSheet();
        try { parsed.replaceSync(css.replace(/@import[^;]+;/g, "")); return rulesText(parsed.cssRules, sheet.href!); } catch { return ""; }
      })());
      return token;
    }
  };
  // Keeps "</style" inside CSS from ending the element early.
  const styleTag = (css: string, media?: string | null) => `<style${media ? ` media="${esc(media)}"` : ""}>${css.replace(/<\//g, "<\\/")}</style>`;

  const placeholder = (el: Element, label: string): string => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return `<div data-pd-id="${idOf(el)}" style="box-sizing:border-box;display:${cs.display === "inline" ? "inline-block" : cs.display};position:${cs.position};top:${cs.top};left:${cs.left};right:${cs.right};bottom:${cs.bottom};margin:${cs.margin};width:${r.width}px;height:${r.height}px;background:repeating-linear-gradient(45deg,#8883 0 8px,#8881 8px 16px);font:12px system-ui;color:#777;overflow:hidden"><span style="padding:6px;display:inline-block">${text(label)}</span></div>`;
  };
  const picture = (el: Element, src: string): string => {
    const r = el.getBoundingClientRect();
    return `<img data-pd-id="${idOf(el)}"${attr(el, "class")}${attr(el, "id")} src="${src}" style="${esc((el as HTMLElement).style.cssText)};width:${r.width}px;height:${r.height}px">`;
  };
  const attr = (el: Element, name: string) => { const v = el.getAttribute(name); return v === null ? "" : ` ${name}="${esc(v)}"`; };

  const children = (n: Node, masked: boolean): string => { let s = ""; n.childNodes.forEach((c) => { s += visit(c, masked); }); return s; };

  const visit = (n: Node, masked: boolean): string => {
    if (n.nodeType === Node.TEXT_NODE) {
      const t = n.nodeValue ?? "";
      return masked ? text(t.replace(/\S/g, "•")) : text(t);
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return "";
    const el = n as HTMLElement;
    const tag = el.localName;
    if (DROP.has(tag) && el.namespaceURI !== "http://www.w3.org/2000/svg") return "";
    if (typeof el.className === "string" && /(^|\s)__pd-/.test(el.className) && !el.className.includes("__pd-flash")) return "";
    if (tag === "style" || (tag === "link" && /\bstylesheet\b/i.test(el.getAttribute("rel") ?? ""))) {
      const sheet = (el as HTMLStyleElement).sheet;
      return sheet && !sheet.disabled ? styleTag(sheetText(sheet), el.getAttribute("media")) : "";
    }
    if (tag === "link") return "";
    masked ||= el.hasAttribute("data-chromo-mask");
    if (tag === "iframe" || tag === "frame") return placeholder(el, "Embedded page");
    if (tag === "canvas" || tag === "video") {
      if (!masked) {
        try { const src = tag === "canvas" ? canvasImage(el as any) : videoFrame(el as any); if (src) return picture(el, src); } catch { /* another site's media */ }
      }
      return placeholder(el, tag === "canvas" ? "Graphic (open the page to see it)" : "Video (open the page to see it)");
    }

    let out = `<${tag} data-pd-id="${idOf(el)}"`;
    let extraStyle = "";
    const isField = tag === "input" || tag === "textarea" || tag === "select";
    const hideValue = isField && (masked || deployed || isSecretField(el));
    for (const a of Array.from(el.attributes)) {
      const name = a.name.toLowerCase();
      if (name.startsWith("on") || name === "srcset" || name === "sizes" || name === "integrity" || name === "nonce" || name === "crossorigin" || name === "loading" || name === "style" || name === "srcdoc" || name === "autofocus" || name === "ping" || name.startsWith("data-pd-")) continue;
      // Dev servers write paths from the developer's disk into these.
      if (SOURCE_ATTRIBUTES.has(name)) continue;
      if (isField && (name === "value" || name === "checked")) continue;
      if (masked && /^(alt|title|aria-label|placeholder|value|data-.*)$/.test(name)) continue;
      if (deployed && name.startsWith("data-") && a.value.length > 60) continue;
      if (name === "src") { if (tag !== "img" && tag !== "input") continue; else if (tag === "img") continue; }
      if (name === "href" || name === "xlink:href") {
        if (a.value.startsWith("#")) { out += ` ${name}="${esc(a.value)}"`; continue; }
        if (tag === "a" || tag === "area") { out += ` href="#"`; continue; }
        if (tag === "image") { try { out += ` ${name}="${assets.ref(new URL(a.value, document.baseURI).href)}"`; } catch { /* */ } }
        continue;
      }
      if (name === "action" || name === "formaction" || name === "target" || name === "background" || name === "poster") continue;
      if (name === "popover" || (name === "open" && tag === "dialog" && el.matches(":modal"))) { if (name === "open") out += " open"; continue; }
      if (!/^[a-z_:][\w:.-]*$/i.test(a.name)) continue;
      out += ` ${a.name}="${esc(a.value)}"`;
    }
    if (tag === "img") {
      const src = (el as HTMLImageElement).currentSrc || (el as HTMLImageElement).src;
      if (src && !masked) out += ` src="${assets.ref(src)}"`;
      else if (masked) { const r = el.getBoundingClientRect(); extraStyle += `;width:${r.width}px;height:${r.height}px;background:#8884`; }
    }
    if (tag === "input") {
      const i = el as HTMLInputElement;
      if (i.type === "checkbox" || i.type === "radio") { if (i.checked && !masked && !deployed) out += " checked"; }
      else if (/^(submit|button|reset)$/.test(i.type)) out += ` value="${esc(masked ? "" : i.value)}"`;
      else if (!hideValue && i.type !== "file") out += ` value="${esc(i.value)}"`;
    }
    if (tag === "option" && (el as HTMLOptionElement).selected && !deployed && !masked) out += " selected";
    try {
      if (tag === "dialog" && el.matches(":modal")) extraStyle += ";position:fixed;inset:0;margin:auto;z-index:2147483000";
      if (el.hasAttribute("popover")) extraStyle += el.matches(":popover-open") ? ";position:fixed;z-index:2147483000" : ";display:none";
    } catch { /* selector not supported */ }
    const style = freeze(el.style?.cssText ?? "", document.baseURI) + extraStyle;
    if (style) out += ` style="${esc(style)}"`;
    if ((el.scrollTop || el.scrollLeft) && el !== document.documentElement && el !== document.body) out += ` data-pd-scroll="${el.scrollLeft},${el.scrollTop}"`;
    out += ">";
    if (VOID.has(tag)) return out;

    const root = shadowOf(el);
    if (root) {
      out += `<template shadowrootmode="open">${children(root, masked)}`;
      for (const s of root.adoptedStyleSheets) out += styleTag(sheetText(s));
      out += "</template>";
    }
    if (tag === "textarea") out += hideValue ? "" : text((el as HTMLTextAreaElement).value);
    else if (tag === "head") {
      out += children(el, masked);
      for (const s of document.adoptedStyleSheets) out += styleTag(sheetText(s));
      // Show finished states: a zero-length animation lands on its last frame.
      out += styleTag("*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;animation-iteration-count:1!important;transition:none!important;caret-color:transparent!important}html{scroll-behavior:auto!important}");
    } else out += children(el, masked || (deployed && el.isContentEditable && el.getAttribute("contenteditable") !== null));
    return out + `</${tag}>`;
  };

  let html = "<!doctype html>" + visit(document.documentElement, false);
  for (const [token, css] of pendingCss) {
    const done = (await css).replace(/<\//g, "<\\/");
    html = html.replace(token, () => done);
  }
  html = await assets.fill(html);

  const doc = document.documentElement;
  const routes = new Set<string>();
  document.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((a) => {
    try {
      const u = new URL(a.href);
      if (u.origin === location.origin && !/\.(pdf|zip|png|jpe?g|svg|xml|json|txt)$/i.test(u.pathname) && !/log.?out|sign.?out|delete|unsubscribe/i.test(u.pathname)) routes.add(u.pathname);
    } catch { /* */ }
  });
  return {
    session, url: location.href, title: document.title, html, width: vw, viewportHeight: vh,
    height: Math.min(Math.max(doc.scrollHeight, document.body?.scrollHeight ?? 0, vh), 20_000),
    routes: [...routes].slice(0, 200), deployed, at: Date.now(),
  };
}

function shadowOf(el: HTMLElement): ShadowRoot | null {
  try { return (chrome as any).dom?.openOrClosedShadowRoot(el) ?? el.shadowRoot; } catch { return el.shadowRoot; }
}

function canvasImage(c: HTMLCanvasElement): string | null {
  if (!c.width || !c.height) return null;
  const url = c.toDataURL("image/png");
  // A WebGL canvas is often already cleared when read; blank is worse than a label.
  const probe = document.createElement("canvas");
  probe.width = probe.height = 16;
  const ctx = probe.getContext("2d")!;
  ctx.drawImage(c, 0, 0, 16, 16);
  return ctx.getImageData(0, 0, 16, 16).data.some((v) => v !== 0) ? url : null;
}
function videoFrame(v: HTMLVideoElement): string | null {
  if (v.readyState < 2 || !v.videoWidth) return null;
  const c = document.createElement("canvas");
  const k = Math.min(1, 1280 / v.videoWidth);
  c.width = v.videoWidth * k; c.height = v.videoHeight * k;
  c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.8);
}

let mutations = 0;
let observer: MutationObserver | null = null;
/** Classes Chromo puts on the page's own elements. Those elements are still the page's. */
const PAGE_MARKERS = new Set(["__pd-flash", "__pd-group", "__pd-editing", "__pd-hide-overlays", "__pd-hidden", "__pd-google-font"]);
const isOurs = (n: Node): boolean => n instanceof Element && (n.id.startsWith("__pd-") || Array.from(n.classList).some((c) => c.startsWith("__pd-") && !PAGE_MARKERS.has(c)));
/** Our overlays and their contents. The page's own root elements carry our state classes, so they never count. */
function insideOurs(n: Node): boolean {
  for (let el = n instanceof Element ? n : n.parentElement; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    if (isOurs(el)) return true;
  }
  return false;
}
/** A change the page made, as opposed to Chromo drawing over it. */
function fromPage(m: MutationRecord): boolean {
  if (m.type === "attributes") {
    if (m.attributeName?.startsWith("data-pd-")) return false;
    if (m.target === document.documentElement && m.attributeName === "class") {
      const classes = (v: string | null) => (v ?? "").split(/\s+/).filter((c) => c && c !== "__pd-hide-overlays").join(" ");
      return classes(m.oldValue) !== classes(document.documentElement.getAttribute("class"));
    }
  }
  if (insideOurs(m.target)) return false;
  if (m.type === "childList") {
    const changed = [...m.addedNodes, ...m.removedNodes];
    return !changed.length || !changed.every(isOurs);
  }
  return true;
}
/** Lets the background worker see when the page has stopped changing. */
export function mutationCount(): number {
  if (!observer) {
    observer = new MutationObserver((list) => { if (list.some(fromPage)) mutations++; });
    observer.observe(document, { subtree: true, childList: true, attributes: true, attributeOldValue: true, characterData: true });
  }
  return mutations;
}

/** Bring a hidden page to its finished state. */
export function settle(): void {
  document.dispatchEvent(new CustomEvent("__pd-settle"));
  finishAnimations();
}
export function finishAnimations(): void {
  if (!document.hidden) return;
  for (const a of document.getAnimations()) {
    try { if (a.effect?.getComputedTiming().endTime === Infinity) continue; a.finish(); } catch { /* */ }
  }
}
