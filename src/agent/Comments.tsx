import { useCallback, useEffect, useRef, useState } from "react";
import type { CommentThread } from "../../companion/src/comments-model";
import { app, onApp, type CommentsView } from "../shared/app";
import { originOf, pathOf } from "../shared/urls";
import { Button, CheckboxInput, DropdownMenu, EmptyState, Notice, Pin, TextArea, TextInput } from "../ds";
import { useAction } from "./store";
import "./agent.css";

export interface FixRequest { thread: CommentThread; text: string }

/** Comment threads for a site: reply, resolve, share by Git or by file. */
export function Comments({ url, canFix, onFix, onCanvas, place }: { url?: string; canFix: boolean; onFix: (f: FixRequest) => void; onCanvas?: boolean; place?: () => void }) {
  const [v, setV] = useState<CommentsView | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [here, setHere] = useState(false);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [run, busy, error] = useAction();
  const file = useRef<HTMLInputElement>(null);
  const load = useCallback((sync?: boolean) => app("comments.view", { url, sync }).then(setV, () => setV(null)), [url]);
  useEffect(() => {
    void load().then(() => load(true));
    const t = setInterval(() => { if (!document.hidden) void load(true); }, 60_000);
    const off = onApp((e) => { if (e.event === "comments" || (e.event === "status")) void load(); if (e.event === "open-thread") setOpen(e.data.thread); });
    return () => { clearInterval(t); off(); };
  }, [load]);
  if (!v) return <EmptyState isCompact title="No website open" description="Open a website to see its comments." />;
  const path = url ? pathOf(url) : "";
  const at = (kind: "reply" | "resolve" | "reopen" | "delete", thread: string, extra: object = {}) => app("comments.add", { url, events: [{ id: crypto.randomUUID(), thread, at: new Date().toISOString(), author: v.me, kind, ...extra } as any] });
  const list = v.threads.map((t, i) => ({ t, n: i + 1 })).filter(({ t }) => (done || !t.resolved) && (!here || (!t.anchor.canvas && t.anchor.path === path)));
  const exportFile = () => run(async () => { const f = await app("comments.export", { url }); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([f.text], { type: "application/json" })); a.download = f.name; a.click(); URL.revokeObjectURL(a.href); });
  return (
    <section className="ag-pad ag-stack">
      {!v.me ? (
        <form className="ag-row" onSubmit={(e) => { e.preventDefault(); void run(async () => { await app("comments.name", { name }); await load(); }); }}><TextInput size="sm" label="Your name" isLabelHidden placeholder="Your name, shown on your comments" value={name} onChange={setName} width="100%" /><Button type="submit" size="sm" variant="primary" label="Save" isDisabled={!name.trim()} /></form>
      ) : <Button size="sm" variant="primary" label="Add a comment" isDisabled={busy} onClick={() => (place ? place() : void run(() => app("comments.place", { on: true })))} />}
      <Site v={v} url={url} onCanvas={onCanvas} reload={() => load(true)} />
      <div className="ag-row ag-wrap">{v.threads.length > 0 && <><CheckboxInput size="sm" label="Resolved" value={done} onChange={setDone} />{!onCanvas && <CheckboxInput size="sm" label="This page only" value={here} onChange={setHere} />}</>}<span className="ag-grow" />
        <DropdownMenu alignment="end" menuWidth={220} button={{ label: "Share", size: "sm", variant: "ghost" }} items={[
          { label: "Export comments to a file", isDisabled: !v.threads.length, onClick: () => void exportFile() },
          { label: "Import a comments file", onClick: () => file.current?.click() },
        ]} />
        <input ref={file} type="file" accept=".json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void run(async () => { const { added } = await app("comments.import", { url, text: await f.text() }); setNote(`Added ${added} new item${added === 1 ? "" : "s"}.`); }); }} /></div>
      {note && <Notice tone="success">{note}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {!list.length && (v.threads.length ? <EmptyState isCompact title="Nothing to show" description={v.threads.every((t) => t.resolved) ? "Every comment is resolved." : "Change the filters above to see more comments."} />
        : <EmptyState isCompact title="No comments yet" description={`Choose Add a comment, then click ${onCanvas ? "the canvas" : "any part of the page"} to leave a note there. An agent can fix it for you later.`} />)}
      {list.map(({ t, n }) => <Item key={t.id} t={t} n={n} open={open === t.id} canFix={canFix} me={v.me} onToggle={() => setOpen(open === t.id ? null : t.id)} act={at} onFix={onFix} onCanvas={onCanvas} />)}
    </section>
  );
}

function Site({ v, url, onCanvas, reload }: { v: CommentsView; url?: string; onCanvas?: boolean; reload: () => void }) {
  const [run, busy, error] = useAction();
  const [none, setNone] = useState(false);
  if (v.site && !v.site.confirmed) return (
    <Notice tone="warning" title="Connect this site to its designs?" label="Connect this site" actions={<><Button size="sm" variant="primary" label="Connect" onClick={() => run(async () => { await app("site.confirm", { yes: true }); reload(); })} /><Button size="sm" label="Cancel" onClick={() => run(async () => { await app("site.confirm", { yes: false }); reload(); })} /></>}><p>It says its canvas and comments live in <code>{v.site.repo}</code>. Continue only if you recognize it.</p></Notice>
  );
  return (
    <div className="ag-dim">
      {v.canSync ? (v.unsent ? `${v.unsent} not sent yet. ` : "Shared through Git. ") : "Saved in this browser. "}
      {v.syncError && <Notice tone="error">{v.syncError} Your comments are safe here.</Notice>}
      {!onCanvas && !v.site && url && /^https?:/.test(url) && <Button size="sm" variant="ghost" label={busy ? "Checking…" : "Connect to this site's canvas"} isDisabled={busy} onClick={() => run(async () => { setNone(false); const p = await app("site.check", {}); setNone(!p); reload(); })} />}
      {!onCanvas && v.site?.confirmed && url && <Button size="sm" variant="ghost" label="Open its canvas" onClick={() => void app("canvas.open", { origin: originOf(url) })} />}
      {none && <div>This site has no chromo.json, so there is no canvas to open. Comments still work.</div>}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

function Item({ t, n, open, canFix, me, onToggle, act, onFix, onCanvas }: { t: CommentThread; n: number; open: boolean; canFix: boolean; me: string; onToggle: () => void; act: (k: any, thread: string, extra?: object) => Promise<unknown>; onFix: (f: FixRequest) => void; onCanvas?: boolean }) {
  const [reply, setReply] = useState("");
  const [fix, setFix] = useState<string | null>(null);
  const [moved, setMoved] = useState(false);
  const [run, busy, error] = useAction();
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) el.current?.scrollIntoView({ block: "nearest" }); }, [open]);
  const first = t.messages[0];
  return (
    <div ref={el} className={`ag-comment ${open ? "is-open" : ""} ${t.resolved ? "is-done" : ""}`}>
      <button className="ag-comment__head" aria-expanded={open} onClick={() => { onToggle(); if (!open && !onCanvas && !t.anchor.canvas) void app("comments.reveal", { thread: t.id }).then((r) => setMoved(!r.found), () => {}); }}><Pin n={n} isDone={t.resolved} /><span className="ag-grow"><b>{first.author}</b> <span className="ag-dim">{t.anchor.canvas ? "Canvas" : t.anchor.path}</span><br />{first.text}</span></button>
      {moved && <div className="ag-dim">The element moved or is gone, so there is no pin.</div>}
      {open && <>
        {t.messages.slice(1).map((m) => <div key={m.id}><b>{m.author}</b> <span className="ag-dim">{new Date(m.at).toLocaleString()}</span><div className="ag-text">{m.text}</div></div>)}
        {t.resolved && <Notice tone="success">Resolved{t.resolvedRef ? `. ${t.resolvedRef}` : ""}</Notice>}
        {fix === null ? <>
          {me && <form className="ag-row" onSubmit={(e) => { e.preventDefault(); void run(async () => { await act("reply", t.id, { text: reply.trim() }); setReply(""); }); }}><TextInput size="sm" label="Reply" isLabelHidden placeholder="Reply" value={reply} onChange={setReply} width="100%" /><Button type="submit" size="sm" label="Reply" isDisabled={!reply.trim() || busy} /></form>}
          <div className="ag-row ag-wrap">{canFix && !t.resolved && <Button size="sm" variant="primary" label="Fix this" onClick={() => setFix(t.messages.map((m) => m.text).join("\n"))} />}
            {me && <Button size="sm" label={t.resolved ? "Reopen" : "Resolve"} isDisabled={busy} onClick={() => run(() => act(t.resolved ? "reopen" : "resolve", t.id))} />}
            {first.author === me && me && <Button size="sm" variant="ghost" label="Delete" isDisabled={busy} onClick={() => run(() => act("delete", t.id, { target: first.id }))} />}</div>
        </> : <Notice tone="warning" title="Check this before an agent sees it" actions={<><Button size="sm" variant="primary" label="Use as prompt" isDisabled={!fix.trim()} onClick={() => { onFix({ thread: t, text: fix.trim() }); setFix(null); }} /><Button size="sm" label="Cancel" onClick={() => setFix(null)} /></>}><p className="ag-dim">Anyone who can comment wrote this, and names are not verified. Edit out anything you did not ask for.</p>
          <TextArea size="sm" label="Instruction for the agent" isLabelHidden rows={4} value={fix} onChange={setFix} /></Notice>}
      </>}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
