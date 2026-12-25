import { useEffect, useRef, useState } from "react";
import { restoreScroll } from "../shared/frame";
import { capturePage, frames, showStored, use, isDeployed } from "./store";

/** Only screens near the view hold a live frame. Others keep their size. */
const near = new Map<Element, (v: boolean) => void>();
let watcher: IntersectionObserver | null = null;
function watch(el: Element, fn: (v: boolean) => void): () => void {
  watcher ??= new IntersectionObserver((l) => l.forEach((e) => near.get(e.target)?.(e.isIntersecting)), { rootMargin: "60%" });
  near.set(el, fn); watcher.observe(el);
  return () => { near.delete(el); watcher!.unobserve(el); };
}

interface Props { id: string; shotKey: string; url: string; title: string; x: number; y: number; width?: number; height?: number; badge?: string; focus?: string; fixedLabel?: boolean }

/** A picture of a page at the width it was captured. Resizing only scales it. */
export function Screen({ id, shotKey, url, title, x, y, width, height, badge, focus }: Props) {
  const shot = use((s) => s.shots[shotKey]);
  const open = use((s) => !!s.expanded[id]);
  const box = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);
  const [offset, setOffset] = useState(0);
  const [shown, setShown] = useState<string | null>(null);
  const isPage = shotKey.startsWith("page:");
  useEffect(() => watch(box.current!, setLive), []);
  useEffect(() => {
    if (!live || !url) return;
    void showStored(shotKey).then((had) => {
      // Deployed pages load only when the reviewer asks.
      if (isPage && url && !isDeployed() && !shot?.busy && (!had || shot?.stale !== false) && !shot?.error) void capturePage(url);
    });
  }, [live, shotKey]);
  const snap = shot?.snap;
  const w = snap?.width ?? 1440, vh = snap?.viewportHeight ?? 900;
  const k = (width ?? w) / w;
  const inner = open ? snap?.height ?? vh : Math.max(height ? height / k : vh, 100);
  const html = snap?.html;
  return (
    <div ref={box} data-node={id} data-screen={shotKey} data-url={url} className="cv-screen" style={{ position: "absolute", left: x, top: y, width: w * k, height: inner * k }}>
      <div className="cv-label" data-label={id}>{badge && <span className="cv-status">{badge}</span>}{title}
        {shot?.busy ? <span className="cv-dim">Updating…</span> : shot?.error ? <span className="cv-bad" title={shot.error}>{snap ? "Out of date" : "Did not load"}</span> : shot?.stale ? <span className="cv-dim">Out of date</span> : null}</div>
      {live && html ? (
        // Two frames briefly overlap on a refresh, so the old picture stays until the new one is drawn.
        [shown && shown !== html ? shown : null, html].filter((h): h is string => !!h).map((h) => (
          <iframe key={hash(h)} title={title} sandbox="allow-same-origin" srcDoc={h} tabIndex={-1} scrolling="no"
            style={{ width: w, height: inner + offset, transform: `scale(${k}) translateY(${-offset}px)`, transformOrigin: "0 0", position: "absolute", border: 0, pointerEvents: "none", background: "#fff", colorScheme: "normal", visibility: h === html || h === shown ? "visible" : "hidden" }}
            onLoad={(e) => { const d = e.currentTarget.contentDocument!; if (h !== html) return; restoreScroll(d); frames.set(id, d); setShown(h);
              if (focus && !open) { try { const el = d.querySelector(focus); if (el) { const r = el.getBoundingClientRect(); setOffset(Math.max(0, Math.min(r.top - vh / 4, (snap?.height ?? vh) - vh))); } } catch { /* selector from the live page */ } } }} />
        ))
      ) : <div className="cv-empty">{shot?.busy ? "Loading page…" : shot?.error ?? (!url ? "Start your site in the Agent tab to see this page" : isPage && isDeployed() ? "Select this page and choose Load" : "")}</div>}
      {shot?.error && snap && <div className="cv-banner">{shot.error}</div>}
    </div>
  );
}
export const offsetOf = (id: string): number => { const f = document.querySelector<HTMLIFrameElement>(`[data-node="${CSS.escape(id)}"] iframe:last-of-type`); const m = f?.style.transform.match(/translateY\((-?[\d.]+)px\)/); return m ? -Number(m[1]) : 0; };
const hash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return `${s.length}.${h}`; };
