import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PageContext, PermissionMode, Thread, Turn, VariantSet } from "../../companion/src/protocol";
import { app, rpc, type BeforeInfo, onApp } from "../shared/app";
import { originOf, sameSite } from "../shared/urls";
import { Button, CheckboxInput, Collapsible, DropdownMenu, EmptyState, Notice, Popover, RadioList, RadioListItem, SegmentedControl, SegmentedControlItem, Selector, Spinner, StatusDot, TextArea, TextInput, Token } from "../ds";
import { Diff } from "./Diff";
import { Picker, type Choice } from "./Picker";
import { Projects } from "./Projects";
import { Setup } from "./Setup";
import { ChevronDown } from "../panel/icons";
import { DOT } from "./status";
import { useAction, type Companion } from "./store";
import "./agent.css";

export interface AgentTarget {
  /** What the prompt is about, shown as a chip */
  label?: string;
  /** The page being looked at */
  url?: string;
  context(): Promise<PageContext | undefined>;
  /** Unsaved edits on the page that would go along */
  drafts: number;
  route: string;
  canvas?: string;
  images?(): Promise<Array<{ mime: string; base64: string }>>;
}
interface Props { c: Companion; target: AgentTarget; seed?: { text: string; key: number; fixing?: string }; onCanvas?: boolean; footer?: ReactNode }

const MODES: Record<PermissionMode, [name: string, what: string]> = {
  supervised: ["Ask first", "The agent asks before it changes a file or runs a command."],
  acceptEdits: ["Edit freely", "The agent changes files by itself and asks before other actions."],
  auto: ["Auto", "The agent decides which actions are safe enough to do without asking."],
  full: ["Full access", "The agent never asks. It can run any command on your computer."],
};

export function AgentPanel({ c, target, seed, onCanvas }: Props) {
  const [setup, setSetup] = useState(false);
  const [projects, setProjects] = useState(false);
  useEffect(() => setProjects(false), [c.status.path]);
  if (c.status.state !== "connected" || projects) return <Projects status={c.status} onBack={c.status.state === "connected" ? () => setProjects(false) : undefined} />;
  if (!c.project) return <div className="ag-pad"><Spinner size="sm" label="Loading project…" /></div>;
  if (setup) return <Setup c={c} onDone={() => setSetup(false)} />;
  return (
    <div className="ag">
      <ProjectBar c={c} onSetup={() => setSetup(true)} onProjects={() => setProjects(true)} />
      <Session key={c.project.path} c={c} target={target} seed={seed} onCanvas={onCanvas} onSetup={() => setSetup(true)} />
    </div>
  );
}

function ProjectBar({ c, onSetup, onProjects }: { c: Companion; onSetup: () => void; onProjects: () => void }) {
  const p = c.project!;
  const [run, busy, error] = useAction();
  return (
    <div className="ag-bar">
      <DropdownMenu button={{ label: p.name, size: "sm", variant: "ghost", isDisabled: busy, tooltip: p.path }} menuWidth={200} items={[
        { label: "Switch project", onClick: onProjects },
        { label: "Manage agents", onClick: onSetup },
        ...(p.managed && p.mode === "none" ? [{ label: "Close project", onClick: () => void run(() => rpc("project.close", {})) }] : []),
      ]} />
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

/** How the site starts. Good defaults, so most people only write a prompt. */
function useStart(c: Companion) {
  const p = c.project!;
  const [mode, setMode] = useState<"worktree" | "inplace">(p.isGit ? "worktree" : "inplace");
  const [env, setEnv] = useState(false);
  // Fields follow the project until the user types in them.
  const [typedCmd, setCmd] = useState<string>();
  const [typedSetup, setSetupCommand] = useState<string>();
  const [address, setAddress] = useState("");
  const typed = address.trim();
  const at = typed && (/^https?:\/\//i.test(typed) ? typed : `http://${/^:?\d+$/.test(typed) ? `localhost:${typed.replace(":", "")}` : typed}`);
  const cmd = typedCmd ?? p.devCommand ?? "";
  const setupCommand = typedSetup ?? p.setupCommand ?? "";
  /** What will run. The panel must show both, because starting agrees to them. */
  const dev = at && mode === "inplace" ? "" : cmd.trim() || p.devCommand || "";
  const setup = mode === "worktree" ? setupCommand.trim() : "";
  const [failed, setFailed] = useState(0);
  const start = async () => {
    try {
      const tab = await app("tab.working", {});
      // Only what the user changed is sent as an override. Consent names exactly what is
      // on screen, so a config that changed meanwhile is refused instead of run.
      const info = await rpc("workspace.start", {
        mode, copyEnv: env, url: at || undefined,
        devCommand: dev && dev !== p.devCommand ? dev : undefined,
        setupCommand: setupCommand.trim() !== (p.setupCommand ?? "") ? setupCommand.trim() : undefined,
        consent: { devCommand: dev || null, setupCommand: setup || null },
      });
      const before = originOf(info.workspaces.find((w) => w.kind === "checkout")?.server.url ?? "");
      const after = info.workspaces.find((w) => w.id === info.active)?.server.url;
      if (!after || tab?.url?.startsWith(chrome.runtime.getURL(""))) return;
      await openWorking(tab, before, originOf(after));
    } catch (e) { setFailed((n) => n + 1); throw e; }
  };
  return { mode, setMode, env, setEnv, cmd, setCmd, setupCommand, setSetupCommand, address, setAddress, at, dev, setup, failed, start };
}

function Start({ c, s, busy, setBusy }: { c: Companion; s: ReturnType<typeof useStart>; busy: boolean; setBusy: (b: boolean) => void }) {
  const p = c.project!;
  const [run, , error] = useAction();
  const apart = s.mode === "worktree";
  const command = <TextInput size="sm" label="Command that starts your site" value={s.cmd} placeholder="npm run dev" onChange={s.setCmd} />;
  return (
    <section className="ag-start" aria-label="Before you start">
      {p.configError && <Notice tone="error">{p.configError}</Notice>}
      {!p.devCommand && command}
      <p className="ag-dim">Your first prompt {s.at ? <>uses your site at <code>{s.at}</code></> : "starts your site"}{s.dev && !s.setup && <> ({s.at && "the copy runs "}<code>{s.dev}</code>)</>}{apart ? ", and the agent works in a separate copy. Your files change only when you choose Keep." : ". The agent changes your files directly, and you can undo each change."}</p>
      {s.setup && <div className="ag-dim">Starting runs these commands in {p.path}:
        <ul className="ag-commands">{s.dev && <li>To start your site: <code>{s.dev}</code></li>}<li>To set up the separate copy: <code>{s.setup}</code></li></ul>
      </div>}
      {apart && p.envFiles.length > 0 && <CheckboxInput size="sm" label={`Copy ${p.envFiles.join(", ")} too`} description="Your site may need this to start. Agents can read these files." value={s.env} onChange={s.setEnv} />}
      <Collapsible key={s.failed} defaultIsOpen={s.failed > 0} trigger="Options">
        <div className="ag-stack">
          <RadioList label="Where agents work" size="sm" value={s.mode} onChange={(v: string) => s.setMode(v as typeof s.mode)}>
            <RadioListItem value="worktree" label="In a separate copy" isDisabled={!p.isGit} description={p.isGit ? "Compare Before and After, then keep or discard." : "Needs a Git project."} />
            <RadioListItem value="inplace" label="In your files" description="Choose this for Docker or a fixed port." />
          </RadioList>
          {p.devCommand && command}
          <TextInput size="sm" label="Address, if your site is already running" value={s.address} placeholder="localhost:3000" onChange={s.setAddress} />
          {apart && <TextInput size="sm" label="Setup command for the copy" value={s.setupCommand} placeholder="Optional, such as npm run codegen" onChange={s.setSetupCommand} />}
        </div>
      </Collapsible>
      <Button size="sm" label={busy ? "Starting your site…" : "Start my site without a prompt"} isDisabled={busy} onClick={() => { setBusy(true); void run(s.start).finally(() => setBusy(false)); }} />
      {error && <Notice tone="error">{error}</Notice>}
      {p.leftovers.length > 0 && <p className="ag-dim">Work you did not keep last time is still in {p.leftovers.join(", ")}.</p>}
    </section>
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
  const idle = p.mode === "none";
  const s = useStart(c);
  const [starting, setStarting] = useState(false);
  const [threadId, setThread] = useState<string | null>(c.threads[c.threads.length - 1]?.id ?? null);
  useEffect(() => { if (idle) setThread(null); }, [idle]);
  const thread = idle ? undefined : c.threads.find((t) => t.id === threadId);
  const sites = p.workspaces.map((w) => w.server.url).filter((u): u is string => !!u);
  const active = p.workspaces.find((w) => w.id === p.active)?.server.url;
  const elsewhere = !idle && !onCanvas && active && /^https?:/.test(target.url ?? "") && !sites.some((u) => sameSite(u, target.url!));
  const running = thread?.turns[thread.turns.length - 1]?.status === "running";
  const end = useRef<HTMLDivElement>(null);
  const last = thread?.turns[thread.turns.length - 1];
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [last?.text, last?.status, last?.tools.length, c.asks.length]);
  return (
    <>
      {!idle && <Work c={c} onCanvas={onCanvas} />}
      {elsewhere && <div className="ag-work"><Notice tone="warning" title={`This page is not from ${p.name}`} label="Different site" actions={<Button size="sm" label={`Go to ${p.name}`} onClick={() => void chrome.tabs.create({ url: active })} />}>Agents here change {p.name}, not the site you are looking at.</Notice></div>}
      <div className="ag-feed" aria-live="polite">
        {!idle && c.threads.length > 0 && <div className="ag-row">
          {c.threads.length > 1 || !thread ? <Selector size="sm" width="100%" isLabelHidden label="Conversation" value={thread?.id ?? "new"} onChange={(v) => setThread(v === "new" ? null : v)} options={[{ value: "new", label: "New conversation" }, ...c.threads.map((t) => ({ value: t.id, label: t.title }))]} /> : <span className="ag-grow" />}
          {thread && !running && <Button size="sm" variant="ghost" label="New conversation" onClick={() => setThread(null)}>New</Button>}</div>}
        {!thread && !c.variants.length && <EmptyState isCompact title="What should change?" description={onCanvas ? "Select a page or a design and describe the change. The agent changes the real code." : "Select something on the page and describe the change, or edit it by hand and send your edits. The agent changes the real code."} />}
        {thread?.turns.map((t) => <TurnView key={t.id} t={t} thread={thread} />)}
        {c.variants.map((v) => <Variants key={v.id} set={v} onCanvas={onCanvas} />)}
        {c.asks.map((a) => (
          <Notice key={a.id} tone="warning" title={a.title} actions={<>{a.options.map((o) => <Button key={o.id} size="sm" variant={o.allow ? "primary" : "secondary"} label={o.label} onClick={() => void rpc("chat.permission", { id: a.id, option: o.id })} />)}</>}>{a.detail && <pre className="ag-pre">{a.detail}</pre>}</Notice>
        ))}
        {idle && <Start c={c} s={s} busy={starting} setBusy={setStarting} />}
        <div ref={end} />
      </div>
      <Composer c={c} target={target} seed={seed} thread={thread} running={!!running} onThread={setThread} onSetup={onSetup} inplace={(idle ? s.mode : p.mode) === "inplace"} start={idle ? s.start : undefined} starting={starting} setStarting={setStarting} />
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
        {!onCanvas && before.status !== "off" && <Button size="sm" label={before.status === "updating" ? "Updating Before…" : before.status === "missing" ? "No Before here" : "Hold to see Before"} isDisabled={before.status !== "ready"} tooltip={before.error ?? "Or hold the B key on the page"} onPointerDown={hold(true)} onPointerUp={hold(false)} onPointerLeave={hold(false)} onKeyDown={(e) => { if (e.key === " " && !e.repeat) hold(true)(); }} onKeyUp={hold(false)} />}
        <span className="ag-grow" />
        <Button size="sm" variant="primary" label="Keep" tooltip={p.mode === "worktree" ? "Add the changes to your project" : "Compare new changes from here"} isDisabled={busy} onClick={() => run(async () => {
          setNote("");
          const r = await rpc("workspace.keep", {});
          if (!r.ok) throw new Error(`You edited the same lines in ${r.conflicts.join(", ")}. Nothing was changed. Save or undo your edit, then keep again.`);
          setNote(p.mode === "worktree" ? (r.files.length ? `Added to your project, not committed: ${r.files.join(", ")}` : "There was nothing new to keep.") : "Kept. New changes are compared from here.");
          if (diff) setDiff(await rpc("workspace.diff", {}));
        })} />
        <DropdownMenu hasChevron={false} alignment="end" menuWidth={200} button={{ label: "More", size: "sm", variant: "ghost", isDisabled: busy }} items={[
          { label: diff ? "Hide all changes" : "Show all changes", onClick: () => void (diff ? setDiff(null) : run(async () => setDiff(await rpc("workspace.diff", {})))) },
          ...(!onCanvas && p.mode === "worktree" && before.status !== "off" ? [{ label: "Open Before in a tab", onClick: () => void run(() => app("before.open", {})) }] : []),
          { type: "divider" as const },
          { label: p.mode === "worktree" ? "Discard and end" : "End session", onClick: () => setSure(true) },
        ]} />
      </div>
      {sure && <Notice tone="warning" title={p.mode === "worktree" ? "Close this session? Changes you have not kept are deleted." : "End this session? Your files stay as they are now."} label="End this session?" actions={<><Button size="sm" variant="destructive" label={p.mode === "worktree" ? "Discard changes" : "End session"} isDisabled={busy} onClick={() => run(async () => {
          const tab = await app("tab.working", {});
          const now = originOf(server?.url ?? ""), old = originOf(p.workspaces.find((w) => w.kind === "checkout")?.server.url ?? "");
          await rpc("workspace.discard", {});
          setSure(false);
          if (tab && old && !sameSite(old, now) && sameSite(tab.url, now)) { const u = new URL(tab.url); await chrome.tabs.update(tab.id, { url: old + u.pathname + u.search }); }
        })} /><Button size="sm" label="Cancel" onClick={() => setSure(false)} /></>} />}
      {server && server.status !== "running" && <Notice tone="error">The site {server.status === "starting" ? "is starting…" : `stopped. ${server.error ?? ""}`} {server.status !== "starting" && <Button size="sm" variant="ghost" label="Start it again" onClick={() => run(() => rpc("server.restart", { workspace: p.active }))} />}</Notice>}
      {diff && (diff.files.length ? <Diff open files={diff.files} patch={diff.patch} /> : <p className="ag-dim">No changes yet.</p>)}
      {note && <Notice tone="success">{note}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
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
      {t.tools.length > 0 && <ul className="ag-tools">{t.tools.slice(-6).map((x) => <li key={x.id}><StatusDot {...DOT[x.status]} />{x.title}</li>)}</ul>}
      {t.text && <div className="ag-text">{t.text.trim()}</div>}
      {t.status === "running" && <div className="ag-row ag-dim"><StatusDot variant="accent" label="Working" isPulsing />{t.agent} is working…</div>}
      {t.status === "failed" && <Notice tone="error">{t.error ?? "The agent stopped with an error."}</Notice>}
      {t.status === "cancelled" && <div className="ag-dim">Stopped.</div>}
      {t.status === "undone" ? <div className="ag-dim">Undone.</div> : t.files.length > 0 && <>
        <Diff files={t.files} patch={t.patch ?? ""} onUndoFile={t.files.length > 1 ? (f) => void undo([f]) : undefined} />
        <Button size="sm" variant="ghost" label="Undo this change" isDisabled={busy} onClick={() => undo()} />
      </>}
      {risky.length > 0 && t.status === "done" && <Notice tone="warning" title={`Check ${risky.map((f) => f.path).join(", ")}`} actions={<Button size="sm" label="I checked, restart the site" onClick={() => run(() => rpc("server.restart", { workspace: t.workspace }))} />}><p className="ag-dim">These files can run commands. Review them before restarting the site.</p></Notice>}
      {error && <Notice tone="error">{error}</Notice>}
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
      {set.note && <p className="ag-dim">{set.note}</p>}
      <ul className="ag-list">
        {set.variants.map((v) => (
          <li key={v.id} className="ag-agent">
            <div className="ag-row ag-wrap"><StatusDot {...DOT[v.status]} /><div className="ag-grow"><b>{v.label}</b><div className="ag-dim">{v.agent} · {{ queued: "Waiting", working: "Working…", ready: "Ready", failed: "Failed", applied: "On the page now" }[v.status]}</div></div>
              {(v.status === "ready" || v.status === "applied") && <>
                <Button size="sm" label={v.status === "applied" ? "Put back" : "Open"} isDisabled={busy} onClick={() => run(async () => {
                  check(await rpc("variants.show", { set: set.id, variant: v.status === "applied" ? null : v.id }));
                  if (set.mode === "servers") { const url = (await rpc("variants.list", {})).find((s) => s.id === set.id)?.variants.find((x) => x.id === v.id)?.url; if (url) await app("pages.open", { url }); }
                })} />
                <Button size="sm" label="Tweak" onClick={() => setTweak(tweak?.id === v.id ? null : { id: v.id, text: "" })} />
                <Button size="sm" variant="primary" label="Use this" isDisabled={busy || making} onClick={() => run(async () => check(await rpc("variants.use", { set: set.id, variant: v.id })))} /></>}
            </div>
            {tweak?.id === v.id && <form className="ag-row ag-wrap" onSubmit={(e) => { e.preventDefault(); void run(async () => { await rpc("variants.tweak", { set: set.id, variant: v.id, prompt: tweak.text, from: tweak.from }); setTweak(null); }); }}><TextInput size="sm" label={`Change ${v.label}`} isLabelHidden hasAutoFocus placeholder="What should change?" value={tweak.text} onChange={(v) => setTweak({ ...tweak, text: v })} width="100%" /><Button type="submit" size="sm" variant="primary" label="Send" isDisabled={!tweak.text.trim() || busy} />
              {others(v.id).length > 0 && <Selector size="sm" label="Borrow from" value={tweak.from ?? "none"} onChange={(from) => setTweak({ ...tweak, from: from === "none" ? undefined : from })} options={[{ value: "none", label: "No other version" }, ...others(v.id).map((o) => ({ value: o.id, label: o.label }))]} />}</form>}
            {v.error && <Notice tone="error">{v.error}</Notice>}
          </li>
        ))}
      </ul>
      <div className="ag-row">{!onCanvas && <Button size="sm" label="Compare on canvas" onClick={() => void app("canvas.open", {})} />}<Button size="sm" variant="ghost" label={making ? "Stop and discard" : "Discard all"} isDisabled={busy} onClick={() => run(() => rpc("variants.discard", { set: set.id }))} /></div>
      {error && <Notice tone="error">{error}</Notice>}
    </article>
  );
}

const PREF = "agentChoice";
function Composer({ c, target, seed, thread, running, onThread, onSetup, inplace, start, starting, setStarting }: { start?: () => Promise<void>; starting: boolean; setStarting: (b: boolean) => void; c: Companion; target: AgentTarget; seed?: Props["seed"]; thread?: Thread; running: boolean; onThread: (id: string | null) => void; onSetup: () => void; inplace: boolean }) {
  const [text, setText] = useState("");
  const [choice, setChoice] = useState<Choice>({ agent: "" });
  const [mode, setMode] = useState<PermissionMode>("acceptEdits");
  const [count, setCount] = useState(1);
  const [others, setOthers] = useState<Choice[]>([]);
  const [single, setSingle] = useState(false);
  const [run, busy, error] = useAction();
  const fixing = useRef<string | undefined>(undefined);
  const agents = c.agents ?? [];
  // The side panel and the canvas share one choice, even while both are open.
  useEffect(() => {
    const take = (v?: { choice: Choice; mode: PermissionMode }) => { if (v) { setChoice(v.choice); setMode(v.mode); } };
    const changed = (ch: Record<string, chrome.storage.StorageChange>, area: string) => { if (area === "local" && ch[PREF]) take(ch[PREF].newValue); };
    chrome.storage.onChanged.addListener(changed);
    void chrome.storage.local.get(PREF).then((r) => take(r[PREF]));
    return () => chrome.storage.onChanged.removeListener(changed);
  }, []);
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
    // Read these first: starting moves the page to the working copy.
    const context = await target.context(), images = count > 1 ? undefined : await target.images?.();
    if (start) { setStarting(true); try { await start(); } finally { setStarting(false); } }
    if (count > 1) {
      const runs = [eff, ...others].slice(0, count);
      while (runs.length < count) runs.push(eff);
      await rpc("variants.create", { prompt, route: target.route, context, mode: inplace || single ? "one-at-a-time" : "servers", runs, permission: useMode, canvas: target.canvas });
    } else {
      const r = await rpc("chat.send", { thread: thread?.id, ...eff, mode: useMode, prompt, context, images: images?.length ? images : undefined });
      onThread(r.thread);
      if (fixing.current) await app("comments.fixing", { thread: fixing.current });
    }
    fixing.current = undefined;
    setText(""); setCount(1);
  });
  return (
    <form className="ag-composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      {(target.label || target.drafts > 0) && <div className="ag-row ag-wrap">{target.label && <Token size="sm" color="blue" label={target.label} />}{target.drafts > 0 && <Token size="sm" label={`${target.drafts} edit${target.drafts > 1 ? "s" : ""} on the page`} />}</div>}
      <TextArea size="sm" label="Prompt" isLabelHidden rows={3} placeholder={target.drafts ? "Add instructions, or just send your edits" : "What should change?"} value={text} onChange={setText} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!running) void send(); } }} />
      <div className="ag-row">
        {c.agents ? <Picker agents={agents} value={eff} onChange={(v) => save(v, mode)} onSetup={onSetup} /> : <span className="ag-row ag-dim"><Spinner size="sm" aria-label="Loading" />Looking for agents…</span>}
        {modes.length > 0 && <Popover label="Prompt options" placement="above" alignment="start" width={290} padding={3} content={<div className="ag-stack">
          <RadioList label="Permissions" size="sm" value={useMode} onChange={(m: string) => save(eff, m as PermissionMode)}>{modes.map((m) => <RadioListItem key={m} value={m} label={MODES[m][0]} description={MODES[m][1]} />)}</RadioList>
          <SegmentedControl size="sm" layout="fill" label="Versions to make" value={String(count)} onChange={(n: string) => setCount(Number(n))}>{["1", "2", "3"].map((n) => <SegmentedControlItem key={n} value={n} label={n === "1" ? "1 version" : n} />)}</SegmentedControl>
          {count > 1 && <>
            {Array.from({ length: count - 1 }, (_, i) => <div className="ag-row" key={i}><span className="ag-dim">Version {"BC"[i]}</span><Picker agents={agents} value={others[i] ?? eff} onSetup={onSetup} onChange={(v) => setOthers((o) => { const n = [...o]; for (let k = 0; k < i; k++) n[k] ??= eff; n[i] = v; return n; })} /></div>)}
            {!inplace && <CheckboxInput size="sm" label="Make them one at a time, on one server" value={single} onChange={setSingle} />}</>}
        </div>}><Button size="sm" variant="ghost" label="Prompt options" endContent={<ChevronDown size={12} />}>{MODES[useMode][0]}{count > 1 ? ` · ${count} versions` : ""}</Button></Popover>}
        <span className="ag-grow" />
        {running ? <Button size="sm" variant="destructive" label="Stop" onClick={() => void rpc("chat.cancel", { thread: thread!.id })} />
          : <Button type="submit" size="sm" variant="primary" label={starting ? "Starting your site…" : busy ? "Sending…" : "Send"} isDisabled={busy || starting || (!text.trim() && !target.drafts)} />}
      </div>
      {c.agents && !usable.length && <Button size="sm" label="Set up an agent" onClick={onSetup} />}
      {error && <Notice tone="error">{error}{/sign|install|log ?in/i.test(error) && <Button size="sm" variant="ghost" label="Fix" onClick={onSetup} />}</Notice>}
    </form>
  );
}
