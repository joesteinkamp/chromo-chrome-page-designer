import { useEffect, useState } from "react";
import { isContainer, type CanvasNode, type CanvasOp, type Style } from "../../companion/src/canvas-model";
import { useAction } from "../agent/store";
import { Button, CheckboxInput, Dialog, DialogHeader, EmptyState, InlineField, InlineSelect, Notice, TextArea, ToggleButton } from "../ds";
import * as act from "./actions";
import { ICONS } from "./icons";
import { isAuto } from "./shapes";
import { boxOf, pictureOfElement } from "./geometry";
import { capturePage, commit, get, isDeployed, node, openPage, pageUrl, readonly, saveImage, selected, set, use, fail } from "./store";

const Field = ({ onSave, wide, ...p }: { label: string; value: string | number | undefined; onSave: (v: string) => void; list?: string; placeholder?: string; wide?: boolean }) => <InlineField {...p} onSave={onSave} isWide={wide} isDisabled={readonly()} />;
const Section = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="cv-sec"><h3>{title}</h3><div className="cv-grid">{children}</div></section>;
const unit = (v: string) => (/^-?\d+(\.\d+)?$/.test(v) ? `${v}px` : v);

export function Inspector({ onPrompt }: { onPrompt: (text: string) => void }) {
  const selection = use((s) => s.selection), hit = use((s) => s.hit);
  use((s) => s.doc);
  const nodes = selected();
  if (!nodes.length) return <EmptyState isCompact title="Nothing selected" description="Select a page or a design. Double-click a page to open the real tab and edit it." />;
  if (nodes.length > 1) return <Many key={selection.join()} n={nodes.length} />;
  const n = nodes[0];
  return n.type === "page" ? <PageInfo n={n} key={n.id} hasHit={!!hit} /> : <Design n={n} key={n.id} onPrompt={onPrompt} />;
}

function Aligns() {
  return <Section title="Align"><div className="cv-btns">{([["left", "Left"], ["hcenter", "Center"], ["right", "Right"], ["top", "Top"], ["vcenter", "Middle"], ["bottom", "Bottom"]] as const).map(([k, t]) => <Button key={k} size="sm" label={t} onClick={() => act.align(k)} />)}</div></Section>;
}
function Shapes({ group }: { group?: CanvasNode }) {
  return <Section title="Combine shapes"><div className="cv-btns">{(["union", "subtract", "intersect", "exclude"] as const).map((k) => <ToggleButton key={k} size="sm" label={k[0].toUpperCase() + k.slice(1)} isPressed={group?.boolean === k} onPressedChange={() => act.combine(k)} />)}<ToggleButton size="sm" label="Mask" isPressed={!!group?.mask} onPressedChange={act.mask} /></div></Section>;
}
function Many({ n }: { n: number }) {
  if (readonly()) return <p className="ag-pad">{n} objects selected</p>;
  return <div><p className="ag-pad">{n} objects selected</p><Aligns />
    <Section title="Space out"><div className="cv-btns"><Button size="sm" label="Horizontally" onClick={() => act.distribute("x")} /><Button size="sm" label="Vertically" onClick={() => act.distribute("y")} /></div></Section>
    <Section title="Arrange"><div className="cv-btns"><Button size="sm" label="Group" onClick={() => act.wrap("group")} /><Button size="sm" label="Frame" onClick={() => act.wrap("frame")} /><Button size="sm" label="Auto layout" onClick={act.toggleAuto} /></div></Section><Shapes /></div>;
}

function Tokens() {
  const tokens = use((s) => s.tokens);
  return <><datalist id="cv-colors">{tokens.filter((t) => t.isColor).map((t) => <option key={t.name} value={`var(${t.name})`}>{t.value}</option>)}</datalist><datalist id="cv-sizes">{tokens.filter((t) => !t.isColor && /^-?[\d.]+(px|rem|em|%)$/.test(t.value.trim())).map((t) => <option key={t.name} value={`var(${t.name})`}>{t.value}</option>)}</datalist></>;
}
function Color({ label, value, onSave }: { label: string; value: string; onSave: (v: string) => void }) {
  const tokens = use((s) => s.tokens).filter((t) => t.isColor);
  return <div className="cv-color is-wide"><Field wide label={label} value={value} list="cv-colors" placeholder="None" onSave={onSave} />
    {tokens.length > 0 && !readonly() && <div className="cv-swatches" aria-label="Project colors">{tokens.slice(0, 24).map((t) => <button key={t.name} title={`${t.name}: ${t.value}`} aria-label={t.name} aria-pressed={value === `var(${t.name})`} style={{ background: t.value }} onClick={() => onSave(`var(${t.name})`)} />)}</div>}</div>;
}

function Design({ n, onPrompt }: { n: CanvasNode; onPrompt: (text: string) => void }) {
  const project = use((s) => s.project), st = n.style ?? {}, parent = node(n.id)?.parent, inFlow = isAuto(parent), frame = n.type === "frame" || n.type === "section" || n.type === "variants";
  const upd = (v: Record<string, unknown>) => commit([{ op: "update", id: n.id, set: v } as CanvasOp]);
  const style = (v: Record<string, string | number | null>) => upd({ style: v as Style });
  const S = (label: string, key: string, o: { size?: boolean; placeholder?: string; list?: string } = {}) => <Field label={label} value={st[key]} placeholder={o.placeholder} list={o.size ? "cv-sizes" : o.list} onSave={(v) => style({ [key]: v ? (o.size ? unit(v) : v) : null })} />;
  const N = (label: string, key: "x" | "y" | "width" | "height") => <Field label={label} value={n[key]} placeholder={key === "width" || key === "height" ? "Auto" : undefined} onSave={(v) => { const x = parseFloat(v); if (v && !Number.isFinite(x)) return; upd({ [key]: v ? x : null }); }} />;
  const pick = (label: string, key: string, opts: Array<[string, string]>) => <InlineSelect label={label} value={String(st[key] ?? "")} isDisabled={readonly()} onChange={(v) => style({ [key]: v || null })} options={opts.map(([value, label]) => ({ value, label }))} />;
  const text = n.type === "text", vector = n.type === "path" || n.type === "line";
  return (
    <div>
      <Tokens />
      <Section title={n.name ?? n.type[0].toUpperCase() + n.type.slice(1)}>
        <Field wide label="Name" value={n.name} onSave={(v) => upd({ name: v || null })} />
        {!inFlow && <>{N("X", "x")}{N("Y", "y")}</>}{N("W", "width")}{N("H", "height")}
        {n.type === "frame" && !parent && !readonly() && <div className="cv-btns is-wide">{([["Desktop", 1440, 900], ["Tablet", 834, 1112], ["Phone", 390, 844]] as const).map(([t, width, height]) => <ToggleButton key={t} size="sm" label={t} isPressed={n.width === width} tooltip={`${width} × ${height}`} onPressedChange={() => upd({ width, height })} />)}</div>}
      </Section>
      {frame && !readonly() && <Section title="Layout">
        <div className="cv-btns is-wide"><ToggleButton size="sm" label="Auto layout" isPressed={isAuto(n)} onPressedChange={act.toggleAuto} /></div>
        {isAuto(n) && <>{pick("Direction", "flexDirection", [["row", "Across"], ["column", "Down"]])}{S("Gap", "gap", { size: true })}{S("Padding", "padding", { size: true })}{pick("Align", "alignItems", [["flex-start", "Start"], ["center", "Center"], ["flex-end", "End"], ["stretch", "Stretch"]])}{pick("Spread", "justifyContent", [["", "Packed"], ["center", "Center"], ["flex-end", "End"], ["space-between", "Space between"]])}{pick("Wrap", "flexWrap", [["", "No"], ["wrap", "Yes"]])}</>}
      </Section>}
      {inFlow && <Section title="In its row"><div className="is-wide"><CheckboxInput size="sm" label="Fill the available space" value={!!st.flexGrow} isDisabled={readonly()} onChange={(on) => style(on ? { flexGrow: 1, minWidth: "0" } : { flexGrow: null, minWidth: null })} /></div></Section>}
      {!["group", "icon", "note", "instance"].includes(n.type) || n.boolean ? <Section title={text ? "Text" : "Fill"}>
        {text ? <><Color label="Color" value={String(st.color ?? "")} onSave={(v) => style({ color: v || null })} />{S("Size", "fontSize", { size: true, placeholder: "16px" })}{pick("Weight", "fontWeight", [["", "Regular"], ["500", "Medium"], ["600", "Semibold"], ["700", "Bold"], ["800", "Extra bold"]])}{S("Line height", "lineHeight")}{pick("Align", "textAlign", [["", "Left"], ["center", "Center"], ["right", "Right"]])}{S("Font", "fontFamily")}{S("Spacing", "letterSpacing", { size: true })}</>
          : <Color label="Fill" value={String(st[vector ? "fill" : "background"] ?? "")} onSave={(v) => style({ [vector ? "fill" : "background"]: v || null })} />}
      </Section> : null}
      {n.type === "icon" && <Section title="Icon"><InlineSelect isWide label="Icon" value={n.icon ?? ""} isDisabled={readonly()} onChange={(icon) => upd({ icon })} options={Object.keys(ICONS).map((k) => ({ value: k, label: k }))} /><Color label="Color" value={String(st.color ?? "")} onSave={(v) => style({ color: v || null })} /></Section>}
      {!["note", "group", "icon"].includes(n.type) && <Section title="Stroke and effects">
        {vector ? <><Color label="Stroke" value={String(st.stroke ?? "")} onSave={(v) => style({ stroke: v || null })} /><Field label="Width" value={st.strokeWidth} onSave={(v) => style({ strokeWidth: parseFloat(v) || null })} /></> : !text && <>{S("Stroke", "border", { placeholder: "1px solid #ddd" })}{S("Corners", "borderRadius", { size: true })}{S("Shadow", "boxShadow", { placeholder: "0 4px 12px #0003" })}</>}
        {S("Opacity", "opacity", { placeholder: "1" })}
      </Section>}
      {n.type === "note" ? null : <Section title="Note for agents"><Notes value={n.context} onSave={(v) => upd({ context: v || null })} /></Section>}
      {!readonly() && <>
        {n.type === "group" && <Shapes group={n} />}
        {frame && !parent && <Section title="Build">
          <InlineSelect isWide label="Status" value={n.status ?? "idea"} onChange={(status) => upd({ status })} options={[{ value: "idea", label: "Idea" }, { value: "building", label: "Building" }, { value: "built", label: "Built" }]} />
          {project && <div className="cv-btns is-wide"><Button size="sm" variant="primary" label="Build this" onClick={() => onPrompt(`Build "${n.name ?? "this design"}" as real code. Use the project's own components and tokens where they fit.`)} />
            <Button size="sm" label="Sketch options" onClick={() => onPrompt(`Sketch 3 alternatives of "${n.name ?? "this design"}" on the canvas with canvas_apply. Put them in a "variants" node beside it, as frames with the status "idea". Do not change any code.`)} /></div>}
        </Section>}
        {(isContainer(n) || n.reusable) && n.type !== "variants" && <Section title="Reuse"><div className="cv-btns"><Button size="sm" label="Add a linked copy" onClick={() => act.makeInstance(n.id)} />{n.reusable && <Button size="sm" label="Stop reusing" onClick={() => upd({ reusable: null })} />}</div></Section>}
        {n.type === "instance" && n.ref && <Overrides n={n} />}
        <Aligns />
      </>}
    </div>
  );
}

/** Text changes in a linked copy. The original is not affected. */
function Overrides({ n }: { n: CanvasNode }) {
  const src = node(n.ref!)?.node, texts: CanvasNode[] = [];
  const walk = (x: CanvasNode) => { if (x.type === "text") texts.push(x); x.children?.forEach(walk); };
  if (src) walk(src);
  return <Section title="Text in this copy">{!texts.length && <p className="ag-dim is-wide">Nothing to change here.</p>}{texts.map((t) => <Field key={t.id} wide label={t.name ?? t.text?.slice(0, 20) ?? "Text"} value={n.overrides?.[t.id]?.text ?? t.text} onSave={(v) => commit([{ op: "update", id: n.id, set: { overrides: { ...n.overrides, [t.id]: { ...n.overrides?.[t.id], text: v } } } }])} />)}</Section>;
}
function Notes({ value, onSave }: { value?: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value ?? "");
  useEffect(() => setV(value ?? ""), [value]);
  return <div className="is-wide"><TextArea size="sm" width="100%" isLabelHidden rows={2} label="Note for agents" placeholder="Rules or details an agent should follow" value={v} isDisabled={readonly()} onChange={setV} onBlur={() => { if (v !== (value ?? "")) onSave(v.trim()); }} /></div>;
}

function PageInfo({ n, hasHit }: { n: CanvasNode; hasHit: boolean }) {
  const url = pageUrl(n.route ?? "/"), key = `page:${url}`;
  const shot = use((s) => s.shots[key]), open = use((s) => !!s.expanded[n.id]), compare = use((s) => !!s.compare[n.route ?? "/"]), project = use((s) => s.project), hit = use((s) => s.hit);
  return (
    <div>
      <Section title={n.name ?? n.route ?? "Page"}>
        <Field wide label="Path" value={n.route} onSave={(v) => { if (v.startsWith("/")) { commit([{ op: "update", id: n.id, set: { route: v } }]); void capturePage(pageUrl(v)); } }} />
        <p className="ag-dim is-wide">{shot?.snap ? `Captured at ${shot.snap.width}px wide, ${new Date(shot.snap.at).toLocaleTimeString()}. Resizing here only scales the picture.` : url ? "Not loaded yet." : "Start your site to load pages."}</p>
        {shot?.error && <Notice tone="error" className="is-wide">{shot.error}</Notice>}
        <div className="cv-btns is-wide">
          <Button size="sm" variant="primary" label="Open to edit" isDisabled={!url} onClick={() => void openPage(url, hasHit ? hit : null)} />
          <Button size="sm" label={shot?.busy ? "Loading…" : shot?.snap ? "Refresh" : isDeployed() ? "Load" : "Refresh"} isDisabled={!url || shot?.busy} onClick={() => void capturePage(url, true)} />
          <ToggleButton size="sm" label={open ? "Show top only" : "Show full page"} isPressed={open} onPressedChange={() => set({ expanded: { ...get().expanded, [n.id]: !open } })} />
          {project?.mode === "worktree" && <ToggleButton size="sm" label={compare ? "Hide Before" : "Compare with Before"} isPressed={compare} onPressedChange={() => set({ compare: { ...get().compare, [n.route ?? "/"]: !compare } })} />}
        </div>
      </Section>
      {hit && hit.node === n.id && <ElementInfo />}
    </div>
  );
}

const SHOW: Array<[string, string]> = [["Font", "font-family"], ["Text size", "font-size"], ["Weight", "font-weight"], ["Color", "color"], ["Fill", "background-color"], ["Padding", "padding"], ["Gap", "gap"], ["Corners", "border-radius"], ["Layout", "display"]];
function ElementInfo() {
  const hit = use((s) => s.hit)!;
  const [run, busy, error] = useAction();
  const [preview, setPreview] = useState<{ url: string; w: number; h: number } | null>(null);
  const p = hit.picked, c = p?.data.componentInfo;
  const add = () => run(async () => { const snap = get().shots[hit.key]?.snap; if (snap) setPreview(await pictureOfElement(snap.html, snap.width, hit.pdId)); });
  return (
    <Section title={c?.componentName ?? p?.data.tag ?? "Element"}>
      {hit.loading && !p && <p className="ag-dim is-wide">Reading the element…</p>}
      {hit.error && <Notice tone="error" className="is-wide">{hit.error}</Notice>}
      {p && <><dl className="cv-props is-wide">{p.context.source && <><dt>Source</dt><dd>{p.context.source}</dd></>}<dt>Size</dt><dd>{Math.round(p.data.rect.width)} × {Math.round(p.data.rect.height)}</dd>{SHOW.map(([t, k]) => { const v = p.context.styles?.[k]; return v && !/^(none|normal|0px|rgba\(0, 0, 0, 0\))$/.test(v) ? [<dt key={k}>{t}</dt>, <dd key={`${k}v`}>{p.data.cssVariables?.[k] ?? v}</dd>] : null; })}</dl></>}
      {!readonly() && <div className="cv-btns is-wide"><Button size="sm" label="Save a picture of this" isDisabled={busy} onClick={add} /></div>}
      {error && <Notice tone="error" className="is-wide">{error}</Notice>}
      {preview && <Dialog isOpen onOpenChange={() => setPreview(null)} width={560} purpose="form">
        <div className="cv-save">
          <DialogHeader title="Save this picture to the project?" onOpenChange={() => setPreview(null)} />
          <img src={preview.url} alt="The element as it will be saved" />
          <p>It goes in <code>design/assets</code> and can be shared through Git. Check that it shows nothing private.</p>
          <div className="ag-row"><Button variant="primary" label="Save" onClick={() => void (async () => { const b = boxOf(hit.node)!; const src = await saveImage(preview.url); act.insert([{ id: `ref-${Date.now().toString(36)}`, type: "image", name: `From ${node(hit.node)?.node.route ?? "page"}`, src, x: Math.round(b.x + b.w + 80), y: Math.round(b.y), width: preview.w, height: preview.h }]); setPreview(null); })().catch(fail)} /><Button label="Cancel" onClick={() => setPreview(null)} /></div>
        </div>
      </Dialog>}
    </Section>
  );
}
