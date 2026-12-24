import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PageContext, PermissionMode, Thread, Turn, VariantSet } from "../../companion/src/protocol";
import { app, rpc, type BeforeInfo, onApp } from "../shared/app";
import { originOf, sameSite } from "../shared/urls";
import { Diff } from "./Diff";
import { Picker, type Choice } from "./Picker";
import { Setup } from "./Setup";
import { useAction, type Companion } from "./store";
import "./agent.css";

export interface AgentTarget {
  /** What the prompt is about, shown as a chip */
  label?: string;
  context(): Promise<PageContext | undefined>;
  /** Unsaved edits on the page that would go along */
  drafts: number;
  route: string;
  canvas?: string;
  images?(): Promise<Array<{ mime: string; base64: string }>>;
}
interface Props { c: Companion; target: AgentTarget; seed?: { text: string; key: number; fixing?: string }; onCanvas?: boolean; footer?: ReactNode }

const MODES: Record<PermissionMode, string> = { supervised: "Ask first", acceptEdits: "Edit files freely", auto: "Auto", full: "Full access" };

export function AgentPanel({ c, target, seed, onCanvas }: Props) {
  const [setup, setSetup] = useState(false);
  if (c.status.state === "unpaired" || c.status.state === "wrong-code") return <Connect wrong={c.status.state === "wrong-code"} />;
  if (c.status.state !== "connected") return <Waiting />;
  if (!c.project) return <p className="ag-pad ag-dim">Loading project…</p>;
  if (setup) return <Setup c={c} onDone={() => setSetup(false)} />;
  return (
    <div className="ag">
      <ProjectBar c={c} onSetup={() => setSetup(true)} />
      {c.project.mode === "none" ? <Start c={c} /> : <Session c={c} target={target} seed={seed} onCanvas={onCanvas} onSetup={() => setSetup(true)} />}
    </div>
  );
}

function Connect({ wrong }: { wrong: boolean }) {
  const [code, setCode] = useState("");
  const [run, busy, error] = useAction();
  return (
    <form className="ag-pad ag-stack" onSubmit={(e) => { e.preventDefault(); void run(() => app("companion.pair", { code })); }}>
      <h2 className="ag-h">Connect to your project</h2>
      <ol className="ag-steps"><li>Open a terminal in your project folder.</li><li>Run <code>npx chromo</code>.</li><li>Paste the code it prints here. You only do this once.</li></ol>
      <input className="ag-input" type="password" autoComplete="off" aria-label="Pairing code" placeholder="Pairing code" value={code} onChange={(e) => setCode(e.target.value)} />
      <button className="ag-btn ag-btn--main" disabled={busy || !code.trim()}>{busy ? "Connecting…" : "Connect"}</button>
      {(error || wrong) && <div className="ag-error" role="alert">{error || "That code does not match. Copy it again from the terminal where npx chromo is running."}</div>}
    </form>
  );
}

function Waiting() {
  const [run, busy] = useAction();
  return (
    <div className="ag-pad ag-stack">
      <h2 className="ag-h">Start your project</h2>
      <p>Run <code>npx chromo</code> in your project folder. This connects by itself.</p>
      <div className="ag-row"><button className="ag-btn ag-btn--main" disabled={busy} onClick={() => run(() => app("companion.status", {}))}>{busy ? "Looking…" : "Look again"}</button>
        <button className="ag-btn" onClick={() => void app("companion.forget", {})}>Use a different code</button></div>
    </div>
  );
}

function ProjectBar({ c, onSetup }: { c: Companion; onSetup: () => void }) {
  const p = c.project!;
  return (
    <div className="ag-bar">
      {c.status.projects.length > 1
        ? <select className="ag-input ag-grow" aria-label="Project" value={p.path} onChange={(e) => void app("companion.use", { path: e.target.value })}>{c.status.projects.map((x) => <option key={x.path} value={x.path}>{x.name}</option>)}</select>
        : <b className="ag-grow" title={p.path}>{p.name}</b>}
      <button className="ag-link" onClick={onSetup}>Agents</button>
    </div>
  );
}

function Start({ c }: { c: Companion }) {
  const p = c.project!;
  const [mode, setMode] = useState<"worktree" | "inplace">(p.isGit ? "worktree" : "inplace");
  const [env, setEnv] = useState(false);
  const [cmd, setCmd] = useState(p.devCommand ?? "");
  const [setupCommand, setSetupCommand] = useState("");
  const [run, busy, error] = useAction();
  const start = () => run(async () => {
    const tab = await app("tab.working", {});
    const info = await rpc("workspace.start", { mode, copyEnv: env, setupCommand: setupCommand.trim() || undefined, devCommand: cmd.trim() && cmd.trim() !== p.devCommand ? cmd.trim() : undefined, consent: true });
    const before = originOf(info.workspaces.find((w) => w.kind === "checkout")?.server.url ?? "");
    const after = info.workspaces.find((w) => w.id === info.active)?.server.url;
    if (!after || tab?.url?.startsWith(chrome.runtime.getURL(""))) return;
    await openWorking(tab, before, originOf(after));
  });
  return (
    <div className="ag-pad ag-stack">
      <h2 className="ag-h">Start a session</h2>
      <label className={`ag-choice ${mode === "worktree" ? "is-on" : ""}`}><input type="radio" name="mode" disabled={!p.isGit} checked={mode === "worktree"} onChange={() => setMode("worktree")} /><span><b>Before and After</b><span className="ag-dim">Agents work in a separate copy on a second server. Your files change only when you choose Keep.{!p.isGit && " Needs a Git project."}</span></span></label>
      <label className={`ag-choice ${mode === "inplace" ? "is-on" : ""}`}><input type="radio" name="mode" checked={mode === "inplace"} onChange={() => setMode("inplace")} /><span><b>In place</b><span className="ag-dim">Agents edit your files directly. You can undo each change. Best for fixed ports and Docker.</span></span></label>
      <label className="ag-label">Command that starts your site<input className="ag-input" value={cmd} placeholder="npm run dev" onChange={(e) => setCmd(e.target.value)} /></label>
      {mode === "worktree" && p.envFiles.length > 0 && <label className="ag-check"><input type="checkbox" checked={env} onChange={(e) => setEnv(e.target.checked)} />Copy {p.envFiles.join(", ")} into the separate copy. Agents can read these files.</label>}
      {mode === "worktree" && <details><summary className="ag-dim">More options</summary><label className="ag-label">Setup command<input className="ag-input" value={setupCommand} placeholder="Optional, such as npm run codegen" onChange={(e) => setSetupCommand(e.target.value)} /></label></details>}
      {p.needsConsent && cmd && <p className="ag-dim">Starting runs <code>{cmd}</code> in {p.path}.</p>}
      <button className="ag-btn ag-btn--main" disabled={busy} onClick={start}>{busy ? "Starting your site…" : p.needsConsent ? "Allow and start" : "Start"}</button>
      {error && <div className="ag-error" role="alert">{error}</div>}
      {p.leftovers.length > 0 && <p className="ag-dim">Work you did not keep last time is still in {p.leftovers.join(", ")}.</p>}
    </div>
  );
}

/** Move the page being edited onto the working copy, with its drafts. */
async function openWorking(tab: { id: number; url: string } | null, before: string, after: string): Promise<void> {
  if (!tab || !sameSite(tab.url, before)) { await chrome.tabs.create({ url: after }); return; }
  if (sameSite(before, after)) return;
  const drafts = await chrome.tabs.sendMessage(tab.id, { type: "GET_CHANGES" }, { frameId: 0 }).then((r) => r?.changes ?? [], () => []);
  const u = new URL(tab.url);
  await chrome.tabs.update(tab.id, { url: after + u.pathname + u.search + u.hash });
  if (!drafts.length) return;
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 250));
    const ok = await chrome.tabs.sendMessage(tab.id, { type: "GET_STATE" }, { frameId: 0 }).then((r) => r?.isActive, () => false);
    if (ok && sameSite((await chrome.tabs.get(tab.id)).url ?? "", after)) { await chrome.tabs.sendMessage(tab.id, { type: "REPLAY_CHANGES", changes: drafts }, { frameId: 0 }); return; }
  }
}

function Session({ c, target, seed, onCanvas, onSetup }: Props & { onSetup: () => void }) {
  const p = c.project!;
  const [threadId, setThread] = useState<string | null>(c.threads[c.threads.length - 1]?.id ?? null);
  const thread = c.threads.find((t) => t.id === threadId);
  const running = thread?.turns[thread.turns.length - 1]?.status === "running";
  const end = useRef<HTMLDivElement>(null);
  const last = thread?.turns[thread.turns.length - 1];
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [last?.text, last?.status, last?.tools.length, c.asks.length]);
  return (
    <>
      <Work c={c} onCanvas={onCanvas} />
      <div className="ag-feed" aria-live="polite">
        {c.threads.length > 1 && <select className="ag-input" aria-label="Conversation" value={threadId ?? ""} onChange={(e) => setThread(e.target.value || null)}><option value="">New conversation</option>{c.threads.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select>}
        {!thread && !c.variants.length && <p className="ag-dim">Select something on the page and describe the change, or edit it by hand and send your edits. The agent changes the real code.</p>}
        {thread?.turns.map((t) => <TurnView key={t.id} t={t} thread={thread} />)}
        {c.variants.map((v) => <Variants key={v.id} set={v} onCanvas={onCanvas} />)}
        {c.asks.map((a) => (
          <div key={a.id} className="ag-ask" role="alertdialog" aria-label={a.title}>
            <b>{a.title}</b>{a.detail && <pre className="ag-pre">{a.detail}</pre>}
            <div className="ag-row ag-wrap">{a.options.map((o) => <button key={o.id} className={`ag-btn ${o.allow ? "ag-btn--main" : ""}`} onClick={() => void rpc("chat.permission", { id: a.id, option: o.id })}>{o.label}</button>)}</div>
          </div>
        ))}
        <div ref={end} />
      </div>
      <Composer c={c} target={target} seed={seed} thread={thread} running={!!running} onThread={setThread} onSetup={onSetup} inplace={p.mode === "inplace"} />
    </>
  );
}

/** Before, the diff, Keep and Discard. */
function Work({ c, onCanvas }: { c: Companion; onCanvas?: boolean }) {
  const p = c.project!;
  const [run, busy, error] = useAction();
  const [diff, setDiff] = useState<{ files: any[]; patch: string } | null>(null);
  const [note, setNote] = useState("");
  const [sure, setSure] = useState(false);
  const [before, setBefore] = useState<BeforeInfo>({ status: "off" });
  useEffect(() => { void app("before.info", {}).then(setBefore, () => {}); return onApp((e) => { if (e.event === "before") setBefore(e.data); }); }, []);
  const doneTurns = c.threads.reduce((n, t) => n + t.turns.filter((x) => x.status !== "running").length, 0);
  useEffect(() => { if (diff) void rpc("workspace.diff", {}).then(setDiff, () => {}); }, [doneTurns]);
  const server = p.workspaces.find((w) => w.id === p.active)?.server;
  const hold = (on: boolean) => () => void app("before.show", { on }).catch(() => {});
  return (
    <div className="ag-work">
      <div className="ag-row ag-wrap">
        {!onCanvas && before.status !== "off" && <button className="ag-btn" disabled={before.status !== "ready"} title={before.error ?? "Or hold B on the page"} onPointerDown={hold(true)} onPointerUp={hold(false)} onPointerLeave={hold(false)}
          onKeyDown={(e) => { if (e.key === " " && !e.repeat) hold(true)(); }} onKeyUp={hold(false)}>{before.status === "updating" ? "Updating Before…" : before.status === "missing" ? "No Before here" : "Hold for Before (B)"}</button>}
        {!onCanvas && p.mode === "worktree" && before.status !== "off" && <button className="ag-btn" onClick={() => run(() => app("before.open", {}))}>Open Before</button>}
        <button className="ag-btn" aria-expanded={!!diff} onClick={() => (diff ? setDiff(null) : run(async () => setDiff(await rpc("workspace.diff", {}))))}>{diff ? "Hide changes" : "Show changes"}</button>
        <span className="ag-grow" />
        <button className="ag-btn ag-btn--main" disabled={busy} onClick={() => run(async () => {
          setNote("");
          const r = await rpc("workspace.keep", {});
          if (!r.ok) throw new Error(`You edited the same lines in ${r.conflicts.join(", ")}. Nothing was changed. Save or undo your edit, then keep again.`);
          setNote(p.mode === "worktree" ? (r.files.length ? `Added to your project, not committed: ${r.files.join(", ")}` : "There was nothing new to keep.") : "Kept. New changes are compared from here.");
          if (diff) setDiff(await rpc("workspace.diff", {}));
        })}>Keep changes</button>
        <button className="ag-btn" disabled={busy} onClick={() => setSure(true)}>{p.mode === "worktree" ? "Discard" : "End session"}</button>
      </div>
      {sure && <div className="ag-ask" role="alertdialog" aria-label="End this session?"><b>{p.mode === "worktree" ? "Close this session? Changes you have not kept are deleted." : "End this session? Your files stay as they are now."}</b>
        <div className="ag-row"><button className="ag-btn ag-btn--danger" disabled={busy} onClick={() => run(async () => {
          const tab = await app("tab.working", {});
          const now = originOf(server?.url ?? ""), old = originOf(p.workspaces.find((w) => w.kind === "checkout")?.server.url ?? "");
          await rpc("workspace.discard", {});
          setSure(false);
          if (tab && old && !sameSite(old, now) && sameSite(tab.url, now)) { const u = new URL(tab.url); await chrome.tabs.update(tab.id, { url: old + u.pathname + u.search }); }
        })}>{p.mode === "worktree" ? "Discard changes" : "End session"}</button><button className="ag-btn" onClick={() => setSure(false)}>Cancel</button></div></div>}
      {server && server.status !== "running" && <div className="ag-error">The site {server.status === "starting" ? "is starting…" : `stopped. ${server.error ?? ""}`} {server.status !== "starting" && <button className="ag-link" onClick={() => run(() => rpc("server.restart", { workspace: p.active }))}>Start it again</button>}</div>}
      {diff && (diff.files.length ? <Diff files={diff.files} patch={diff.patch} /> : <p className="ag-dim">No changes yet.</p>)}
      {note && <div className="ag-note" role="status">{note}</div>}
      {error && <div className="ag-error" role="alert">{error}</div>}
    </div>
  );
}

function TurnView({ t, thread }: { t: Turn; thread: Thread }) {
  const [run, busy, error] = useAction();
  const undo = (paths?: string[]) => run(async () => { const r = await rpc("chat.undo", { thread: thread.id, turn: t.id, paths }); if (!r.ok) throw new Error(`${r.conflicts.join(", ")} changed since then, so nothing was undone.`); });
  const risky = t.files.filter((f) => f.sensitive);
  return (
    <article className="ag-turn">
      <div className="ag-you">{t.prompt}</div>
      {t.tools.length > 0 && <ul className="ag-tools">{t.tools.slice(-6).map((x) => <li key={x.id}><span className={`ag-dot ag-dot--${x.status}`} />{x.title}</li>)}</ul>}
      {t.text && <div className="ag-text">{t.text.trim()}</div>}
      {t.status === "running" && <div className="ag-dim">{t.agent} is working…</div>}
      {t.status === "failed" && <div className="ag-error" role="alert">{t.error ?? "The agent stopped with an error."}</div>}
      {t.status === "cancelled" && <div className="ag-dim">Stopped.</div>}
      {t.status === "undone" ? <div className="ag-dim">Undone.</div> : t.files.length > 0 && <>
        <Diff files={t.files} patch={t.patch ?? ""} onUndoFile={(f) => void undo([f])} />
        <button className="ag-link" disabled={busy} onClick={() => undo()}>Undo this change</button>
      </>}
      {risky.length > 0 && t.status === "done" && <div className="ag-ask"><b>Check {risky.map((f) => f.path).join(", ")}</b><p className="ag-dim">These files can run commands. Review them before restarting the site.</p><button className="ag-btn" onClick={() => run(() => rpc("server.restart", { workspace: t.workspace }))}>I checked, restart the site</button></div>}
      {error && <div className="ag-error" role="alert">{error}</div>}
    </article>
  );
}

function Variants({ set, onCanvas }: { set: VariantSet; onCanvas?: boolean }) {
  const [run, busy, error] = useAction();
  const [tweak, setTweak] = useState<{ id: string; text: string; from?: string } | null>(null);
  const others = (id: string) => set.variants.filter((x) => x.id !== id && (x.status === "ready" || x.status === "applied"));
  const making = set.variants.some((v) => v.status === "queued" || v.status === "working");
  const check = (r: { ok: boolean; conflicts?: string[] }) => { if (!r.ok) throw new Error(`You edited the same lines in ${r.conflicts?.join(", ")}. Nothing was changed.`); };
  return (
    <article className="ag-turn">
      <div className="ag-you">{set.prompt}</div>
      <ul className="ag-list">
        {set.variants.map((v) => (
          <li key={v.id} className="ag-agent">
            <div className="ag-row ag-wrap"><span className={`ag-dot ag-dot--${v.status}`} /><div className="ag-grow"><b>{v.label}</b><div className="ag-dim">{v.agent} · {{ queued: "Waiting", working: "Working…", ready: "Ready", failed: "Failed", applied: "On the page now" }[v.status]}</div></div>
              {(v.status === "ready" || v.status === "applied") && <>
                <button className="ag-btn" disabled={busy} onClick={() => run(async () => {
                  check(await rpc("variants.show", { set: set.id, variant: v.status === "applied" ? null : v.id }));
                  if (set.mode === "servers") { const url = (await rpc("variants.list", {})).find((s) => s.id === set.id)?.variants.find((x) => x.id === v.id)?.url; if (url) await app("pages.open", { url }); }
                })}>{v.status === "applied" ? "Put back" : "Open"}</button>
                <button className="ag-btn" onClick={() => setTweak(tweak?.id === v.id ? null : { id: v.id, text: "" })}>Tweak</button>
                <button className="ag-btn ag-btn--main" disabled={busy || making} onClick={() => run(async () => check(await rpc("variants.use", { set: set.id, variant: v.id })))}>Use this</button></>}
            </div>
            {tweak?.id === v.id && <form className="ag-row ag-wrap" onSubmit={(e) => { e.preventDefault(); void run(async () => { await rpc("variants.tweak", { set: set.id, variant: v.id, prompt: tweak.text, from: tweak.from }); setTweak(null); }); }}><input className="ag-input ag-grow" autoFocus aria-label={`Change ${v.label}`} placeholder="What should change?" value={tweak.text} onChange={(e) => setTweak({ ...tweak, text: e.target.value })} /><button className="ag-btn ag-btn--main" disabled={!tweak.text.trim() || busy}>Send</button>
              {others(v.id).length > 0 && <label className="ag-check">Borrow from<select className="ag-chip" value={tweak.from ?? ""} onChange={(e) => setTweak({ ...tweak, from: e.target.value || undefined })}><option value="">no other variant</option>{others(v.id).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>}</form>}
            {v.error && <div className="ag-error">{v.error}</div>}
          </li>
        ))}
      </ul>
      <div className="ag-row">{!onCanvas && <button className="ag-btn" onClick={() => void app("canvas.open", {})}>Compare on canvas</button>}<button className="ag-link" disabled={busy} onClick={() => run(() => rpc("variants.discard", { set: set.id }))}>{making ? "Stop and discard" : "Discard all"}</button></div>
      {error && <div className="ag-error" role="alert">{error}</div>}
    </article>
  );
}

const PREF = "agentChoice";
function Composer({ c, target, seed, thread, running, onThread, onSetup, inplace }: { c: Companion; target: AgentTarget; seed?: Props["seed"]; thread?: Thread; running: boolean; onThread: (id: string | null) => void; onSetup: () => void; inplace: boolean }) {
  const [text, setText] = useState("");
  const [choice, setChoice] = useState<Choice>({ agent: "" });
  const [mode, setMode] = useState<PermissionMode>("acceptEdits");
  const [count, setCount] = useState(1);
  const [others, setOthers] = useState<Choice[]>([]);
  const [single, setSingle] = useState(false);
  const [run, busy, error] = useAction();
  const fixing = useRef<string | undefined>(undefined);
  const agents = c.agents ?? [];
  useEffect(() => { void chrome.storage.local.get(PREF).then((r) => { if (r[PREF]) { setChoice(r[PREF].choice); setMode(r[PREF].mode); } }); }, []);
  useEffect(() => { if (seed) { setText(seed.text); fixing.current = seed.fixing; } }, [seed?.key]);
  const usable = agents.filter((a) => a.state === "ready" || a.state === "unknown");
  const agent = agents.find((a) => a.id === choice.agent) ?? usable[0];
  const eff: Choice = agent ? (agent.id === choice.agent ? choice : { agent: agent.id }) : choice;
  const modes = agent?.modes ?? [];
  const useMode = modes.includes(mode) ? mode : modes.includes("acceptEdits") ? "acceptEdits" : modes[0] ?? "supervised";
  const save = (ch: Choice, m: PermissionMode) => { setChoice(ch); setMode(m); void chrome.storage.local.set({ [PREF]: { choice: ch, mode: m } }); };
  const send = () => run(async () => {
    const prompt = text.trim() || (target.drafts ? "Apply the edits I made on the page to the code." : "");
    if (!prompt) throw new Error("Write what you want changed.");
    if (!agent || !usable.includes(agent)) throw new Error("Set up an agent first.");
    const context = await target.context();
    if (count > 1) {
      const runs = [eff, ...others].slice(0, count);
      while (runs.length < count) runs.push(eff);
      await rpc("variants.create", { prompt, route: target.route, context, mode: inplace || single ? "one-at-a-time" : "servers", runs, permission: useMode, canvas: target.canvas });
    } else {
      const images = await target.images?.();
      const r = await rpc("chat.send", { thread: thread?.id, ...eff, mode: useMode, prompt, context, images: images?.length ? images : undefined });
      onThread(r.thread);
      if (fixing.current) await app("comments.fixing", { thread: fixing.current });
    }
    fixing.current = undefined;
    setText(""); setCount(1);
  });
  return (
    <form className="ag-composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      {(target.label || target.drafts > 0) && <div className="ag-row ag-wrap">{target.label && <span className="ag-tag" title={target.label}>{target.label}</span>}{target.drafts > 0 && <span className="ag-tag">{target.drafts} edit{target.drafts > 1 ? "s" : ""} on the page</span>}</div>}
      <textarea className="ag-input" rows={3} aria-label="Prompt" placeholder={target.drafts ? "Add instructions, or just send your edits" : "What should change?"} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!running) void send(); } }} />
      {count > 1 && <div className="ag-stack">{Array.from({ length: count - 1 }, (_, i) => <div className="ag-row" key={i}><span className="ag-dim">Variant {"BC"[i]}</span><Picker agents={agents} value={others[i] ?? eff} onSetup={onSetup} onChange={(v) => setOthers((o) => { const n = [...o]; for (let k = 0; k < i; k++) n[k] ??= eff; n[i] = v; return n; })} /></div>)}
        {!inplace && <label className="ag-check"><input type="checkbox" checked={single} onChange={(e) => setSingle(e.target.checked)} />Make them one at a time, on one server</label>}</div>}
      <div className="ag-row ag-wrap">
        {c.agents ? <Picker agents={agents} value={eff} onChange={(v) => save(v, mode)} onSetup={onSetup} /> : <span className="ag-dim">Looking for agents…</span>}
        {modes.length > 0 && <select className="ag-chip" aria-label="Permissions" value={useMode} onChange={(e) => save(eff, e.target.value as PermissionMode)}>{modes.map((m) => <option key={m} value={m}>{MODES[m]}</option>)}</select>}
        <select className="ag-chip" aria-label="Variants" value={count} onChange={(e) => setCount(Number(e.target.value))}><option value={1}>1 version</option><option value={2}>2 variants</option><option value={3}>3 variants</option></select>
        <span className="ag-grow" />
        {thread && !running && <button type="button" className="ag-link" onClick={() => onThread(null)}>New</button>}
        {running ? <button type="button" className="ag-btn ag-btn--danger" onClick={() => void rpc("chat.cancel", { thread: thread!.id })}>Stop</button>
          : <button className="ag-btn ag-btn--main" disabled={busy || (!text.trim() && !target.drafts)}>{busy ? "Sending…" : "Send"}</button>}
      </div>
      {c.agents && !usable.length && <button type="button" className="ag-btn" onClick={onSetup}>Set up an agent</button>}
      {error && <div className="ag-error" role="alert">{error}{/sign|install|log ?in/i.test(error) && <button type="button" className="ag-link" onClick={onSetup}>Fix</button>}</div>}
    </form>
  );
}
