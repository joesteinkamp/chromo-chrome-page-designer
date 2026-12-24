import { useEffect, useRef, useState } from "react";
import type { Specimens } from "../frame";
import { Heading, Text } from "../../src/ds";
import { ICONS } from "../../src/canvas/icons";
import * as panelIcons from "../../src/panel/icons";
import "../../src/content/overlay-tokens.css";
import { Row, State } from "./State";

/** Shows the value a token has right now, in the current mode. */
function Swatches({ names }: { names: string[] }) {
  const list = useRef<HTMLUListElement>(null);
  const [v, setV] = useState<string[]>([]);
  useEffect(() => {
    const read = () => setV([...list.current!.querySelectorAll("i")].map((i) => hex(getComputedStyle(i).backgroundColor)));
    read();
    const q = matchMedia("(prefers-color-scheme: dark)"); q.addEventListener("change", read);
    return () => q.removeEventListener("change", read);
  }, []);
  return <ul className="fr-swatches" ref={list}>{names.map((n, i) => <li key={n}><i className={n.startsWith("--__pd") ? "__pd-swatch" : undefined} style={{ background: `var(${n})` }} /><span><b>{n.replace(/^--(color-|__pd-)?/, "")}</b><code>{v[i]}</code></span></li>)}</ul>;
}
function hex(css: string): string {
  const n = css.match(/[\d.]+/g)?.map(Number);
  if (!n || !css.startsWith("rgb")) return css;
  const h = n.slice(0, 3).map((x) => Math.round(x).toString(16).padStart(2, "0")).join("");
  return `#${h}${n[3] !== undefined ? ` at ${Math.round(n[3] * 100)}%` : ""}`;
}
const c = (...n: string[]) => n.map((x) => `--color-${x}`);

export default {
  color: () => <>
    <State wide name="Surfaces" note="Neutral grays, so the page being designed keeps its own colors."><Swatches names={c("background-body", "background-card", "background-popover", "background-muted", "neutral", "overlay-hover", "overlay-pressed", "track")} /></State>
    <State wide name="Text and icons"><Swatches names={c("text-primary", "text-secondary", "text-disabled", "icon-primary", "icon-secondary", "icon-disabled")} /></State>
    <State wide name="Lines"><Swatches names={c("border", "border-emphasized", "border-control")} /></State>
    <State wide name="Accent" note="The fill carries white text. For accent text on a surface, use text-accent."><Swatches names={c("accent", "on-accent", "accent-muted", "text-accent", "icon-accent")} /></State>
    <State wide name="Status"><Swatches names={["success", "error", "warning"].flatMap((s) => c(s, `on-${s}`, `${s}-muted`, `text-${s}`, `icon-${s}`))} /></State>
    <State wide name="Canvas" note="The last six are drawn over designs, so they are the same in both modes."><Swatches names={["stage", "stage-dot", "stage-text", "stage-text-dim", "placeholder", "section", "section-line", "chip", "select", "element", "guide", "variants", "note", "on-note"].map((x) => `--cv-${x}`)} /></State>
    <State wide name="On web pages" note="Overlays cannot load the theme, because it would change the page. They get this copy, made by npm run theme."><Swatches names={["bg", "bg-popover", "bg-input", "hover", "border", "border-strong", "text", "text-dim", "accent", "accent-dim", "accent-text", "on-accent", "success", "danger", "select", "multi", "measure", "margin", "padding", "match"].map((x) => `--__pd-${x}`)} /></State>
  </>,
  type: () => <>
    <State wide name="Headings"><Heading level={1}>Level 1: page title</Heading><Heading level={2}>Level 2: panel title</Heading><Heading level={3}>Level 3: group title</Heading></State>
    <State wide name="Text">{(["large", "body", "label", "supporting", "code"] as const).map((t) => <div key={t}><Text type={t}>{t}: Select something on the page to edit it</Text></div>)}</State>
    <State wide name="Sizes">{["xs", "sm", "base", "lg", "xl", "2xl"].map((s) => <div key={s} style={{ fontSize: `var(--font-size-${s})` }}>font-size-{s}: 1440 × 900</div>)}</State>
    <State wide name="Colors">{(["primary", "secondary", "disabled", "accent"] as const).map((t) => <div key={t}><Text color={t}>{t}</Text></div>)}</State>
  </>,
  space: () => <>
    <State wide name="Spacing">{["0-5", "1", "1-5", "2", "3", "4", "5", "6", "8"].map((s) => <Row key={s}><code style={{ width: 90 }}>spacing-{s}</code><i style={{ height: 12, width: `var(--spacing-${s})`, background: "var(--color-accent)" }} /></Row>)}</State>
    <State wide name="Control heights"><Row>{["sm", "md", "lg"].map((s) => <span key={s} style={{ display: "grid", placeItems: "center", width: 90, height: `var(--size-element-${s})`, background: "var(--color-neutral)", borderRadius: "var(--radius-element)" }}>{s}</span>)}</Row></State>
    <State wide name="Corners"><Row>{["inner", "element", "container"].map((s) => <span key={s} style={{ display: "grid", placeItems: "center", width: 110, height: 56, background: "var(--color-neutral)", borderRadius: `var(--radius-${s})` }}>{s}</span>)}</Row></State>
    <State wide name="Elevation"><Row>{["low", "med", "high"].map((s) => <span key={s} style={{ display: "grid", placeItems: "center", width: 110, height: 56, margin: 12, background: "var(--color-background-popover)", boxShadow: `var(--shadow-${s})`, borderRadius: "var(--radius-container)" }}>{s}</span>)}</Row></State>
  </>,
  icons: () => <>
    <State wide name="Interface"><ul className="fr-icons">{Object.entries(panelIcons).map(([n, I]) => { const Icon = I as (p: { size?: number }) => React.ReactNode; return <li key={n}><Icon size={16} />{n.replace(/Icon$/, "")}</li>; })}</ul></State>
    <State wide name="For canvas designs" note="What the Icon tool offers in a sketch."><ul className="fr-icons">{Object.entries(ICONS).map(([n, d]) => <li key={n}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>{n}</li>)}</ul></State>
  </>,
} satisfies Specimens;
