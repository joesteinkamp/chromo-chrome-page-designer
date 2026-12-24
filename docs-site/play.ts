/** Small helpers that put a story into a state the way a person would. */
export const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function find<T>(what: string, fn: () => T | null | undefined | false, ms = 6000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`Could not find ${what}`);
    await pause(30);
  }
}
const seen = (e: Element) => e.getClientRects().length > 0;
const all = <T extends Element = HTMLElement>(css: string) => [...document.querySelectorAll<T>(css)].filter(seen);
export const get = <T extends Element = HTMLElement>(css: string, n = 0) => find(css, () => all<T>(css)[n]);
const named = (e: HTMLElement, name: string) => e.innerText?.trim() === name || e.getAttribute("aria-label") === name || [...((e as HTMLButtonElement).labels ?? [])].some((l) => l.textContent?.trim() === name);
export const button = (name: string, n = 0) => find(`button "${name}"`, () => all("button, summary, [role=tab], [role=option], [role=menuitem], [role=radio]").filter((e) => named(e, name) && !(e as HTMLButtonElement).disabled)[n]);
export const click = async (name: string, n = 0) => { (await button(name, n)).click(); await pause(60); };
export async function type(label: string, value: string): Promise<HTMLElement> {
  const x = await find(`field "${label}"`, () => all<HTMLInputElement>("input, textarea").find((e) => e.getAttribute("aria-label") === label || e.placeholder === label || [...(e.labels ?? [])].some((l) => l.textContent?.trim() === label)));
  x.focus();
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(x), "value")!.set!.call(x, value);
  x.dispatchEvent(new Event("input", { bubbles: true }));
  await pause(40);
  return x;
}
export const key = async (k: string, on: EventTarget = document.activeElement ?? document.body, init: KeyboardEventInit = {}) => { on.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init })); await pause(40); };

export interface Point { x: number; y: number }
export const at = (e: Element, fx = 0.5, fy = 0.5): Point => { const r = e.getBoundingClientRect(); return { x: r.left + r.width * fx, y: r.top + r.height * fy }; };
export function mouse(type: string, p: Point, init: MouseEventInit = {}): void {
  let target = document.elementFromPoint(p.x, p.y) ?? document.body;
  for (let inner; (inner = target.shadowRoot?.elementFromPoint(p.x, p.y)) && inner !== target;) target = inner;
  const o = { bubbles: true, cancelable: true, composed: true, clientX: p.x, clientY: p.y, view: window, ...init };
  target.dispatchEvent(type.startsWith("pointer") ? new PointerEvent(type, { pointerId: 1, isPrimary: true, ...o }) : new MouseEvent(type, o));
}
/** Press, move and, unless told to hold, let go. */
export async function drag(from: Point, to: Point, o: { hold?: boolean; kind?: "mouse" | "pointer"; init?: MouseEventInit } = {}): Promise<void> {
  const [d, mv, u] = o.kind === "mouse" ? ["mousedown", "mousemove", "mouseup"] : ["pointerdown", "pointermove", "pointerup"];
  mouse(d, from, o.init);
  await pause(20);
  for (let i = 1; i <= 6; i++) { mouse(mv, { x: from.x + ((to.x - from.x) * i) / 6, y: from.y + ((to.y - from.y) * i) / 6 }, o.init); await pause(16); }
  if (!o.hold) { mouse(u, to, o.init); await pause(40); }
}

/** Frames must not move the page around them: keep focus and scrolling inside. */
export function stayInFrame(): void {
  const focus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function () {
    // Someone is typing in the docs search. Leave them there.
    if (window.parent !== window && window.parent.document.activeElement?.matches("input")) return;
    focus.call(this, { preventScroll: true });
  };
  Element.prototype.scrollIntoView = function () {
    const r = this.getBoundingClientRect();
    for (let p = this.parentElement; p; p = p.parentElement) {
      if (p.scrollHeight <= p.clientHeight || !/auto|scroll/.test(getComputedStyle(p).overflowY)) continue;
      const q = p.getBoundingClientRect();
      if (r.bottom > q.bottom) p.scrollTop += r.bottom - q.bottom; else if (r.top < q.top) p.scrollTop -= q.top - r.top;
      return;
    }
  };
}
