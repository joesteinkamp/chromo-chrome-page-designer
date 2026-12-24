import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { DesignSystem, EmptyState, Heading, Link, SegmentedControl, SegmentedControlItem, TextInput } from "../src/ds";
import { byId, groups, type DocPage, type DocStory } from "./catalog";
import "./shell.css";

type Mode = "system" | "light" | "dark";
const MODES: Array<[Mode, string]> = [["system", "System"], ["light", "Light"], ["dark", "Dark"]];
const scheme = (m: Mode) => (m === "system" ? "light dark" : m);
/** #/page or #/page/story */
const route = () => { const [, page = "", story] = location.hash.split("/"); return { page: byId(page) ?? groups[0].pages[0], story }; };
export const frameUrl = (p: DocPage, s?: DocStory) => (p.module === "overlay" ? `overlay.html?story=${s!.id}` : `frame.html?page=${p.id}${s ? `&story=${s.id}` : ""}`);

function Shell() {
  const [at, setAt] = useState(route);
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem("docs-mode") as Mode) ?? "system");
  const [q, setQ] = useState("");
  const main = useRef<HTMLElement>(null);
  useEffect(() => { const l = () => setAt(route()); addEventListener("hashchange", l); return () => removeEventListener("hashchange", l); }, []);
  // The whole theme follows color-scheme, and so do the frames.
  useEffect(() => { document.documentElement.style.colorScheme = scheme(mode); localStorage.setItem("docs-mode", mode); }, [mode]);
  useEffect(() => {
    document.title = `${at.page.title} · Chromo design system`;
    const el = at.story && document.getElementById(at.story);
    if (el) el.scrollIntoView({ block: "start" }); else main.current?.scrollTo(0, 0);
  }, [at]);
  const n = q.trim().toLowerCase();
  const found = useMemo(() => groups.map((g) => ({ ...g, pages: g.pages.map((p) => ({ p, stories: n ? (p.stories ?? []).filter((s) => s.name.toLowerCase().includes(n)) : [] })).filter(({ p, stories }) => !n || stories.length || `${p.title} ${(p.covers ?? []).join(" ")}`.toLowerCase().includes(n)) })).filter((g) => g.pages.length), [n]);
  return (
    <DesignSystem mode={mode}><div className="sh">
      <aside className="sh-side">
        <div className="sh-top">
          <Heading level={2}>Chromo design system</Heading>
          <TextInput size="sm" width="100%" label="Search" isLabelHidden placeholder="Find a component or state" value={q} onChange={setQ} />
          <SegmentedControl size="sm" layout="fill" label="Color mode" value={mode} onChange={(v: string) => setMode(v as Mode)}>{MODES.map(([v, l]) => <SegmentedControlItem key={v} value={v} label={l} />)}</SegmentedControl>
        </div>
        <nav className="sh-nav" aria-label="Pages">
          {!found.length && <EmptyState isCompact title="Nothing found" description="Try the name of a component, or a state such as “error”." />}
          {found.map((g) => <section key={g.title}><h2>{g.title}</h2>{g.pages.map(({ p, stories }) => <div key={p.id}>
            <a href={`#/${p.id}`} aria-current={p === at.page ? "page" : undefined}>{p.title}</a>
            {stories.map((s) => <a key={s.id} className="is-story" href={`#/${p.id}/${s.id}`}>{s.name}</a>)}</div>)}</section>)}
        </nav>
      </aside>
      <main className="sh-main" ref={main} key={at.page.id}>
        <header><Heading level={1}>{at.page.title}</Heading><p>{at.page.about}</p></header>
        {at.page.stories
          ? <div className="sh-stories">{at.page.stories.map((s) => <StoryCard key={s.id} p={at.page} s={s} mode={mode} />)}</div>
          : <Specimen p={at.page} mode={mode} />}
      </main>
    </div></DesignSystem>
  );
}

function StoryCard({ p, s, mode }: { p: DocPage; s: DocStory; mode: Mode }) {
  const [w, h] = s.size ?? p.size ?? [380, 640];
  return (
    <article className="sh-story" id={s.id} style={{ width: w }}>
      <header><h2>{s.name}</h2><Link href={frameUrl(p, s)} target="_blank">Open alone</Link></header>
      {s.note && <p>{s.note}</p>}
      <div className="sh-box is-sizable" style={{ height: h }}><iframe loading="lazy" title={s.name} src={frameUrl(p, s)} style={{ colorScheme: scheme(mode) }} /></div>
    </article>
  );
}

function Specimen({ p, mode }: { p: DocPage; mode: Mode }) {
  const [h, setH] = useState(p.height ?? 200);
  const f = useRef<HTMLIFrameElement>(null);
  useEffect(() => { const l = (e: MessageEvent) => { if (e.origin === location.origin && e.source === f.current?.contentWindow && e.data?.docsHeight) setH(e.data.docsHeight); }; addEventListener("message", l); return () => removeEventListener("message", l); }, []);
  return <div className="sh-box"><iframe ref={f} title={p.title} src={frameUrl(p)} style={{ height: h, colorScheme: scheme(mode) }} /></div>;
}

createRoot(document.getElementById("root")!).render(<Shell />);
