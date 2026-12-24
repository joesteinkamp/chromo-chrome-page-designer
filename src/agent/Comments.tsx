import { useCallback, useEffect, useRef, useState } from "react";
import type { CommentThread } from "../../companion/src/comments-model";
import { app, onApp, type CommentsView } from "../shared/app";
import { originOf, pathOf } from "../shared/urls";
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
  if (!v) return <p className="ag-pad ag-dim">Open a website to see its comments.</p>;
  const path = url ? pathOf(url) : "";
  const at = (kind: "reply" | "resolve" | "reopen" | "delete", thread: string, extra: object = {}) => app("comments.add", { url, events: [{ id: crypto.randomUUID(), thread, at: new Date().toISOString(), author: v.me, kind, ...extra } as any] });
  const list = v.threads.map((t, i) => ({ t, n: i + 1 })).filter(({ t }) => (done || !t.resolved) && (!here || (!t.anchor.canvas && t.anchor.path === path)));
  const exportFile = () => run(async () => { const f = await app("comments.export", { url }); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([f.text], { type: "application/json" })); a.download = f.name; a.click(); URL.revokeObjectURL(a.href); });
  return (
    <section className="ag-pad ag-stack">
      {!v.me ? (
        <form className="ag-row" onSubmit={(e) => { e.preventDefault(); void run(async () => { await app("comments.name", { name }); await load(); }); }}><input className="ag-input ag-grow" aria-label="Your name" placeholder="Your name, shown on your comments" value={name} onChange={(e) => setName(e.target.value)} /><button className="ag-btn ag-btn--main" disabled={!name.trim()}>Save</button></form>
      ) : <button className="ag-btn ag-btn--main" disabled={busy} onClick={() => (place ? place() : void run(() => app("comments.place", { on: true })))}>Add a comment</button>}
      <Site v={v} url={url} onCanvas={onCanvas} reload={() => load(true)} />
      <div className="ag-row ag-wrap"><label className="ag-check"><input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} />Resolved</label>{!onCanvas && <label className="ag-check"><input type="checkbox" checked={here} onChange={(e) => setHere(e.target.checked)} />This page only</label>}<span className="ag-grow" />
        <button className="ag-link" onClick={exportFile} disabled={!v.threads.length}>Export</button><button className="ag-link" onClick={() => file.current?.click()}>Import</button>
        <input ref={file} type="file" accept=".json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void run(async () => { const { added } = await app("comments.import", { url, text: await f.text() }); setNote(`Added ${added} new item${added === 1 ? "" : "s"}.`); }); }} /></div>
      {note && <div className="ag-note" role="status">{note}</div>}
      {error && <div className="ag-error" role="alert">{error}</div>}
      {!list.length && <p className="ag-dim">No comments yet.</p>}
      {list.map(({ t, n }) => <Item key={t.id} t={t} n={n} open={open === t.id} canFix={canFix} me={v.me} onToggle={() => setOpen(open === t.id ? null : t.id)} act={at} onFix={onFix} onCanvas={onCanvas} />)}
    </section>
  );
}

function Site({ v, url, onCanvas, reload }: { v: CommentsView; url?: string; onCanvas?: boolean; reload: () => void }) {
  const [run, busy, error] = useAction();
  const [none, setNone] = useState(false);
  if (v.site && !v.site.confirmed) return (
    <div className="ag-ask" role="alertdialog" aria-label="Connect this site"><b>Connect this site to its designs?</b><p>It says its canvas and comments live in <code>{v.site.repo}</code>. Continue only if you recognize it.</p>
      <div className="ag-row"><button className="ag-btn ag-btn--main" onClick={() => run(async () => { await app("site.confirm", { yes: true }); reload(); })}>Connect</button><button className="ag-btn" onClick={() => run(async () => { await app("site.confirm", { yes: false }); reload(); })}>Cancel</button></div></div>
  );
  return (
    <div className="ag-dim">
      {v.canSync ? (v.unsent ? `${v.unsent} not sent yet. ` : "Shared through Git. ") : "Saved in this browser. Export a file to share them. "}
      {v.syncError && <div className="ag-error">{v.syncError} Your comments are safe here.</div>}
      {!onCanvas && !v.site && url && /^https?:/.test(url) && <button className="ag-link" disabled={busy} onClick={() => run(async () => { setNone(false); const p = await app("site.check", {}); setNone(!p); reload(); })}>{busy ? "Checking…" : "Connect to this site's canvas"}</button>}
      {!onCanvas && v.site?.confirmed && url && <button className="ag-link" onClick={() => void app("canvas.open", { origin: originOf(url) })}>Open its canvas</button>}
      {none && <div>This site has no chromo.json, so there is no canvas to open. Comments still work.</div>}
      {error && <div className="ag-error">{error}</div>}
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
      <button className="ag-row ag-opt" aria-expanded={open} onClick={() => { onToggle(); if (!open && !onCanvas && !t.anchor.canvas) void app("comments.reveal", { thread: t.id }).then((r) => setMoved(!r.found), () => {}); }}><span className="ag-num">{n}</span><span className="ag-grow"><b>{first.author}</b> <span className="ag-dim">{t.anchor.canvas ? "Canvas" : t.anchor.path}</span><br />{first.text}</span></button>
      {moved && <div className="ag-dim">The element moved or is gone, so there is no pin.</div>}
      {open && <>
        {t.messages.slice(1).map((m) => <div key={m.id}><b>{m.author}</b> <span className="ag-dim">{new Date(m.at).toLocaleString()}</span><div className="ag-text">{m.text}</div></div>)}
        {t.resolved && <div className="ag-note">Resolved{t.resolvedRef ? `. ${t.resolvedRef}` : ""}</div>}
        {fix === null ? <>
          {me && <form className="ag-row" onSubmit={(e) => { e.preventDefault(); void run(async () => { await act("reply", t.id, { text: reply.trim() }); setReply(""); }); }}><input className="ag-input ag-grow" aria-label="Reply" placeholder="Reply" value={reply} onChange={(e) => setReply(e.target.value)} /><button className="ag-btn" disabled={!reply.trim() || busy}>Reply</button></form>}
          <div className="ag-row ag-wrap">{canFix && !t.resolved && <button className="ag-btn ag-btn--main" onClick={() => setFix(t.messages.map((m) => m.text).join("\n"))}>Fix this</button>}
            {me && <button className="ag-btn" disabled={busy} onClick={() => run(() => act(t.resolved ? "reopen" : "resolve", t.id))}>{t.resolved ? "Reopen" : "Resolve"}</button>}
            {first.author === me && me && <button className="ag-link" disabled={busy} onClick={() => run(() => act("delete", t.id, { target: first.id }))}>Delete</button>}</div>
        </> : <div className="ag-ask"><b>Check this before an agent sees it</b><p className="ag-dim">Anyone who can comment wrote this, and names are not verified. Edit out anything you did not ask for.</p>
          <textarea className="ag-input" rows={4} aria-label="Instruction for the agent" value={fix} onChange={(e) => setFix(e.target.value)} />
          <div className="ag-row"><button className="ag-btn ag-btn--main" disabled={!fix.trim()} onClick={() => { onFix({ thread: t, text: fix.trim() }); setFix(null); }}>Use as prompt</button><button className="ag-btn" onClick={() => setFix(null)}>Cancel</button></div></div>}
      </>}
      {error && <div className="ag-error">{error}</div>}
    </div>
  );
}
