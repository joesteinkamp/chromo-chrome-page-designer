import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CanvasNode } from "../../companion/src/canvas-model";
import type { CommentThread } from "../../companion/src/comments-model";
import type { PageContext } from "../../companion/src/protocol";
import { AgentPanel, type AgentTarget } from "../agent/AgentPanel";
import { Comments } from "../agent/Comments";
import { useCompanion } from "../agent/store";
import { app, onApp, rpc } from "../shared/app";
import { Button, Heading, IconButton, Notice, Selector, Spinner, Tab, TabList, TextInput, ToggleButton } from "../ds";
import { ChevronDown, EyeIcon, EyeOffIcon } from "../panel/icons";
import { originOf } from "../shared/urls";
import { Inspector } from "./Inspector";
import { addFiles, fit, Stage } from "./Stage";
import { boxOf, onScreen, pictureOf, stage, toWorld, viewFor, zoomAt } from "./geometry";
import * as act from "./actions";
import { addPages, commit, fail, get, isDeployed, node, openFile, pageNodes, pageUrl, readonly, redoStep, refreshPages, select, selected, set, setView, start, undoStep, use, type Tool } from "./store";
import "../panel/panel.css";
import "./canvas.css";

const TOOLS: Array<[Tool, string, string]> = [["select", "Select", "V"], ["hand", "Move around", "H"], ["frame", "Frame", "F"], ["rect", "Rectangle", "R"], ["ellipse", "Ellipse", "O"], ["line", "Line", "L"], ["pen", "Pen", "P"], ["text", "Text", "T"], ["note", "Note", "N"], ["comment", "Comment", "C"]];
type Side = "design" | "agent" | "comments";

export function Canvas() {
  const c = useCompanion();
  const [side, setSide] = useState<Side>("design");
  const [seed, setSeed] = useState<{ text: string; key: number; fixing?: string } | undefined>();
  const [threads, setThreads] = useState<CommentThread[]>([]);
  const ready = use((s) => s.ready), base = use((s) => s.base), hit = use((s) => s.hit), problem = use((s) => s.problem), notice = use((s) => s.notice), source = use((s) => s.source);
  use((s) => s.selection); use((s) => s.doc);
  useEffect(() => start(onScreen), []);
  // While this is open, agents started elsewhere can reach it (background/mcp.ts).
  useEffect(() => {
    let port: chrome.runtime.Port | undefined, off = false;
    const open = () => { if (off) return; try { port = chrome.runtime.connect({ name: "canvas" }); port.onDisconnect.addListener(open); } catch { /* the extension was reloaded */ } };
    open();
    return () => { off = true; port?.disconnect(); };
  }, []);
  const scope = base || location.href;
  const loadThreads = useCallback(() => app("comments.view", { url: scope }).then((v) => setThreads(v.threads), () => {}), [scope]);
  useEffect(() => { if (!ready) return; void loadThreads(); return onApp((e) => { if (e.event === "comments" || e.event === "status") void loadThreads(); }); }, [ready, loadThreads]);

  const sel = selected(), one = sel.length === 1 ? sel[0] : null, design = sel.filter((n) => n.type !== "page");
  const target: AgentTarget = {
    drafts: 0,
    label: hit ? hit.picked?.data.componentInfo?.componentName ?? hit.picked?.data.tag ?? "Element" : one ? one.name ?? one.route ?? one.type : sel.length ? `${sel.length} objects` : undefined,
    route: one?.route ?? "/",
    canvas: source?.kind === "project" ? source.file : undefined,
    context: async (): Promise<PageContext | undefined> => {
      const url = pageUrl(one?.route ?? "/") || "canvas";
      if (hit) return hit.picked?.context ?? (await app("pages.pick", { url: hit.url, pdId: hit.pdId, session: hit.session, fingerprint: hit.print }))?.context ?? { url };
      if (design.length && source?.kind === "project") return { url, canvas: { file: source.file, nodes: design.map((n) => n.id) } };
      return { url };
    },
    images: async () => { if (hit || design.length !== 1) return []; const url = await pictureOf(design[0].id).catch(() => null); return url ? [{ mime: "image/png", base64: url.slice(url.indexOf(",") + 1) }] : []; },
  };
  const prompt = (text: string, fixing?: string) => { setSeed({ text, key: Date.now(), fixing }); setSide("agent"); };
  const addComment = async (text: string, anchor: any) => {
    const v = await app("comments.view", { url: scope });
    if (!v.me) { setSide("comments"); throw new Error("Add your name in the Comments tab first."); }
    const id = crypto.randomUUID();
    await app("comments.add", { url: scope, events: [{ id, thread: id, at: new Date().toISOString(), author: v.me, kind: "comment", text, anchor }] });
    await loadThreads();
  };
  if (!ready) return <div className="cv-load"><Spinner label="Opening the canvas…" /></div>;
  return (
    <div className="cv">
      <TopBar />
      <Left />
      <main className="cv-main"><Stage threads={threads} onComment={addComment} onPin={(id) => { setSide("comments"); chrome.runtime.sendMessage({ type: "APP", method: "comments.openPin", params: { thread: id } }).catch(() => {}); }} />
        <Empty onAgent={() => setSide("agent")} />
        {problem && <div className="cv-toast is-bad" role="alert">{problem} Showing the last good version.</div>}
        {!problem && notice && <div className={`cv-toast ${notice.bad ? "is-bad" : ""}`} role="status">{notice.text}</div>}</main>
      <aside className="cv-right">
        <TabList size="sm" layout="fill" hasDivider value={side} onChange={(v: string) => setSide(v as Side)} aria-label="Panel sections">
          {(["design", "agent", "comments"] as Side[]).filter((s) => s !== "agent" || source?.kind !== "site").map((s) => <Tab key={s} value={s} label={s[0].toUpperCase() + s.slice(1)} />)}
        </TabList>
        {/* Stays mounted so a half-written prompt survives a look at another tab. */}
        <div className="cv-side" hidden={side !== "agent"}><AgentPanel c={c} target={target} seed={seed} onCanvas /></div>
        <div className="cv-side is-scroll" hidden={side === "agent"}>
          {side === "design" && <Inspector onPrompt={prompt} />}
          {side === "comments" && <Comments url={scope} onCanvas canFix={!!c.project} place={() => set({ tool: "comment" })} onFix={(f) => { const a = f.thread.anchor, id = a.canvas?.node ?? pageNodes().find((p) => p.route === a.path)?.id; if (id && node(id)) select([id]); prompt(f.text, f.thread.id); }} />}
        </div>
      </aside>
    </div>
  );
}

function TopBar() {
  const tool = use((s) => s.tool), z = use((s) => s.view.z), source = use((s) => s.source), project = use((s) => s.project), canUndo = use((s) => s.canUndo), canRedo = use((s) => s.canRedo);
  const file = useRef<HTMLInputElement>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const ro = source?.kind === "site";
  return (
    <header className="cv-top">
      {source?.kind === "project" && (naming === null ? <div className="cv-file"><Selector size="sm" width="100%" isLabelHidden label="Canvas" value={source.file} onChange={(f) => { if (f === "+") setNaming(""); else void openFile(f).catch(fail); }}
        options={[...[...new Set([source.file, ...(project?.canvases ?? [])])].map((f) => ({ value: f, label: f.replace(/^design\/|\.canvas\.json$/g, "") })), { value: "+", label: "New canvas…" }]} /></div>
        : <form onSubmit={(e) => { e.preventDefault(); const n = naming.trim().replace(/[^\w .-]+/g, "-"); if (n) void openFile(`design/${n}.canvas.json`).then(() => commit([{ op: "doc", set: { name: naming.trim() } }])).catch(fail); setNaming(null); }}><div className="cv-file"><TextInput size="sm" width="100%" isLabelHidden hasAutoFocus label="Canvas name" placeholder="Canvas name" value={naming} onChange={setNaming} onBlur={() => setNaming(null)} /></div></form>)}
      {source?.kind === "browser" && <span className="ag-dim" title="Open a project in the Agent tab to save canvases there">Saved in this browser</span>}
      {ro && <span className="ag-dim">{originOf(source.origin).replace(/^https?:\/\//, "")} · View only</span>}
      <div className="cv-tools" role="toolbar" aria-label="Tools">
        {TOOLS.filter(([t]) => !ro || ["select", "hand", "comment"].includes(t)).map(([t, label, key]) => <ToggleButton key={t} size="md" isIconOnly label={label} tooltip={`${label} (${key})`} icon={<ToolIcon t={t} />} isPressed={tool === t} onPressedChange={() => set({ tool: t })} />)}
        {!ro && <><IconButton variant="ghost" label="Icon" tooltip="Icon" icon={<svg viewBox="0 0 24 24"><path d="M12 3l2.700 5.700 6.300.8-4.600 4.300 1.200 6.200L12 17l-5.600 3 1.200-6.200L3 9.500l6.300-.8z" /></svg>} onClick={() => { const r = stage.el!.getBoundingClientRect(), p = toWorld(r.left + r.width / 2, r.top + r.height / 2); act.insert([{ id: `icon-${Date.now().toString(36)}`, type: "icon", icon: "star", x: Math.round(p.x), y: Math.round(p.y), width: 24, height: 24 }]); }} />
          <IconButton variant="ghost" label="Import" tooltip="Import an image, SVG or .pen file" icon={<svg viewBox="0 0 24 24"><path d="M12 15V4M7 9l5-5 5 5M5 14v6h14v-6" /></svg>} onClick={() => file.current?.click()} />
          <input ref={file} type="file" hidden multiple accept="image/*,.svg,.pen" onChange={(e) => { const r = stage.el!.getBoundingClientRect(), p = toWorld(r.left + 120, r.top + 120); const f = [...(e.target.files ?? [])]; e.target.value = ""; void addFiles(f, p.x, p.y); }} /></>}
      </div>
      <span className="ag-grow" />
      {!ro && <><Button size="sm" label="Undo" isDisabled={!canUndo} onClick={undoStep} /><Button size="sm" label="Redo" isDisabled={!canRedo} onClick={redoStep} /></>}
      <Button size="sm" label={isDeployed() ? "Load all pages" : "Refresh all"} onClick={() => refreshPages(true, onScreen)} />
      <div className="cv-zoom"><Button size="sm" label="Zoom out" onClick={() => zoomAt(innerWidth / 2, innerHeight / 2, z / 1.25)}>−</Button><Button size="sm" label={`${Math.round(z * 100)}%`} tooltip="Zoom to 100%" onClick={() => zoomAt(innerWidth / 2, innerHeight / 2, 1)} /><Button size="sm" label="Zoom in" onClick={() => zoomAt(innerWidth / 2, innerHeight / 2, z * 1.25)}>+</Button><Button size="sm" label="Fit" tooltip="Fit everything (Shift+1)" onClick={fit} /></div>
    </header>
  );
}
function ToolIcon({ t }: { t: Tool }) {
  const d: Record<Tool, string> = { select: "M6 3l12 9-6 1-3 6z", hand: "M8 12V6a1.500 1.500 0 0 1 3 0v5V4.500a1.500 1.500 0 0 1 3 0V11V6a1.500 1.500 0 0 1 3 0v8c0 4-2 6-5 6-4 0-5-3-7-6.500A1.500 1.500 0 0 1 7.500 12z", frame: "M7 3v18M17 3v18M3 7h18M3 17h18", rect: "M4 5h16v14H4z", ellipse: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z", line: "M5 19L19 5", pen: "M12 3l5 9-3 7h-4l-3-7zM12 3v9M10 19h4v2h-4z", text: "M5 6V4h14v2M12 4v16M9 20h6", note: "M4 4h16v11l-5 5H4zM20 15h-5v5", comment: "M4 5h16v11H11l-5 4v-4H4z" };
  return <svg viewBox="0 0 24 24"><path d={d[t]} /></svg>;
}

const LockIcon = ({ isOpen }: { isOpen: boolean }) => <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d={isOpen ? "M8 11V7a4 4 0 0 1 7.500-2" : "M8 11V7a4 4 0 0 1 8 0v4"} /></svg>;

function Left() {
  const doc = use((s) => s.doc), selection = use((s) => s.selection);
  return (
    <aside className="cv-left">
      <Pages />
      <h3 className="cv-h">Layers</h3>
      <div className="cv-layers" role="tree" aria-label="Layers">{[...doc.nodes].reverse().map((n) => <Layer key={n.id} n={n} depth={0} selection={selection} />)}</div>
    </aside>
  );
}
function Layer({ n, depth, selection }: { n: CanvasNode; depth: number; selection: string[] }) {
  const [open, setOpen] = useState(false);
  const on = selection.includes(n.id), holds = useMemo(() => { const f = (l?: CanvasNode[]): boolean => !!l?.some((c) => selection.includes(c.id) || f(c.children)); return f(n.children); }, [n, selection]);
  const show = open || holds;
  const [name, setName] = useState<string | null>(null);
  const upd = (v: object) => commit([{ op: "update", id: n.id, set: v }]);
  return (
    <div role="treeitem" aria-selected={on} aria-expanded={n.children?.length ? show : undefined}>
      <div className={`cv-layer ${on ? "is-on" : ""} ${n.hidden ? "is-off" : ""}`} style={{ paddingLeft: 8 + depth * 14 }}>
        <button className={`cv-caret ${show ? "" : "is-closed"}`} aria-label={show ? "Collapse" : "Expand"} style={{ visibility: n.children?.length ? "visible" : "hidden" }} onClick={() => setOpen(!show)}><ChevronDown size={12} /></button>
        {name === null ? <button className="cv-name" onClick={(e) => select(e.shiftKey ? [...selection, n.id] : [n.id])} onDoubleClick={() => (n.type === "page" || readonly() ? (() => { const b = boxOf(n.id); if (b) setView(viewFor(b)); })() : setName(n.name ?? ""))}>{n.name ?? n.route ?? (n.type === "text" ? n.text?.slice(0, 30) : null) ?? n.type[0].toUpperCase() + n.type.slice(1)}</button>
          : <input className="cv-rename" autoFocus aria-label="Layer name" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => { if (name.trim() !== (n.name ?? "")) upd({ name: name.trim() || null }); setName(null); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setName(null); }} />}
        {!readonly() && n.type !== "page" && <><button className={`cv-eye ${n.locked ? "is-on" : ""}`} aria-label={n.locked ? "Unlock" : "Lock"} title={n.locked ? "Unlock" : "Lock"} onClick={() => upd({ locked: n.locked ? null : true })}><LockIcon isOpen={!n.locked} /></button><button className={`cv-eye ${n.hidden ? "is-on" : ""}`} onClick={() => upd({ hidden: n.hidden ? null : true })} aria-label={n.hidden ? "Show" : "Hide"} title={n.hidden ? "Show" : "Hide"}>{n.hidden ? <EyeOffIcon size={12} /> : <EyeIcon size={12} />}</button></>}
      </div>
      {show && n.children && [...n.children].reverse().map((c) => <Layer key={c.id} n={c} depth={depth + 1} selection={selection} />)}
    </div>
  );
}

function Pages() {
  const [open, setOpen] = useState(false), [path, setPath] = useState(""), [routes, setRoutes] = useState<string[]>([]);
  const base = use((s) => s.base), shots = use((s) => s.shots), doc = use((s) => s.doc), project = use((s) => s.project), source = use((s) => s.source);
  useEffect(() => { if (open && project) void rpc("project.routes", {}).then(setRoutes, () => {}); }, [open, project]);
  const have = new Set(pageNodes().map((n) => n.route)); void doc;
  const found = [...new Set(["/", ...routes, ...Object.values(shots).flatMap((s) => s.snap?.routes ?? [])])].filter((r) => !have.has(r) && !/[[\]:$*]/.test(r)).sort();
  if (source?.kind === "site") return null;
  const add = (l: string[]) => { if (!base) { fail(new Error("Start a session in the Agent tab, or open your site and choose Canvas.")); return; } addPages(l); };
  return (
    <div>
      <button className="cv-h cv-h--btn" aria-expanded={open} onClick={() => setOpen(!open)}>Add pages<span className={`cv-caret ${open ? "" : "is-closed"}`}><ChevronDown size={12} /></span></button>
      {open && <div className="cv-pages">
        <form className="ag-row" onSubmit={(e) => { e.preventDefault(); if (path.trim()) { add([`/${path.trim().replace(/^\/+/, "")}`]); setPath(""); } }}><TextInput size="sm" width="100%" isLabelHidden label="Page path" placeholder="/pricing" value={path} onChange={setPath} /><Button type="submit" size="sm" label="Add" isDisabled={!path.trim()} /></form>
        {found.length > 1 && <Button size="sm" variant="ghost" label={`Add ${found.length > 20 ? "the first 20" : `all ${found.length}`}`} onClick={() => add(found.slice(0, 20))} />}
        {found.slice(0, 60).map((r) => <button key={r} className="cv-name" onClick={() => add([r])}>{r}</button>)}
      </div>}
      <Button size="sm" variant="ghost" label="Clear snapshots" onClick={() => void app("pages.clear", {}).then(() => { const shots = Object.fromEntries(Object.entries(get().shots).map(([k]) => [k, {}])); set({ shots, hit: null }); }, fail)} />
    </div>
  );
}

function Empty({ onAgent }: { onAgent: () => void }) {
  const n = use((s) => s.doc.nodes.length), base = use((s) => s.base);
  const [url, setUrl] = useState("");
  if (n || readonly()) return null;
  return (
    <div className="cv-start">
      <Heading level={2}>See your pages side by side</Heading>
      {base ? <><p>Add the pages you want to compare, or press F and draw a frame to sketch a new one.</p><Button size="sm" variant="primary" label="Add the home page" onClick={() => addPages(["/"])} /></>
        : <><p>Start your site from the Agent tab to see its pages here. You can also press F and draw a frame.</p><Button size="sm" variant="primary" label="Start my site" onClick={onAgent} /><p>Or view a site that is already running:</p><form className="ag-row" onSubmit={(e) => { e.preventDefault(); const o = originOf(/^https?:/.test(url) ? url : `http://${url}`); if (o) location.search = `?site=${encodeURIComponent(o)}`; }}><TextInput size="sm" width="100%" isLabelHidden label="Site address" placeholder="http://localhost:3000" value={url} onChange={setUrl} /><Button type="submit" size="sm" label="Open" /></form></>}
    </div>
  );
}
