import { useState } from "react";
import type { AgentInfo } from "../../companion/src/protocol";
import { rpc } from "../shared/app";
import { useAction, type Companion } from "./store";

const LABEL: Record<AgentInfo["state"], string> = { ready: "Ready", "needs-sign-in": "Needs sign-in", outdated: "Outdated", "not-installed": "Not installed", unknown: "Installed" };
const step = (a: AgentInfo) => (a.state === "not-installed" ? { action: "install" as const, label: "Install", cmd: a.installCommand } : a.state === "outdated" ? { action: "update" as const, label: "Update", cmd: a.updateCommand } : a.state === "needs-sign-in" ? { action: "login" as const, label: "Sign in", cmd: a.loginCommand } : null);

function Row({ a, c }: { a: AgentInfo; c: Companion }) {
  const [run, busy, error] = useAction();
  const [details, setDetails] = useState(false);
  const s = step(a);
  const out = c.setupOutput[a.id];
  const go = () => run(async () => {
    c.patch((o) => ({ setupOutput: { ...o.setupOutput, [a.id]: "" } }));
    const r = await rpc("agents.setup", { id: a.id, action: s!.action });
    c.patch({ agents: await rpc("agents.list", { refresh: true }) });
    if (!r.ok) throw new Error("That did not finish. Open the details to see why.");
  });
  return (
    <li className="ag-agent">
      <div className="ag-row">
        <span className={`ag-dot ag-dot--${a.state}`} />
        <div className="ag-grow"><b>{a.name}</b><div className="ag-dim">{LABEL[a.state]}{a.version ? ` · ${a.version}` : ""}{a.state === "outdated" && a.minVersion ? ` (needs ${a.minVersion})` : ""}</div></div>
        {busy ? <button className="ag-btn" onClick={() => void rpc("agents.cancelSetup", { id: a.id })}>Cancel</button>
          : s?.cmd ? <button className="ag-btn ag-btn--main" onClick={go}>{s.label}</button> : null}
        {(a.custom || a.id !== a.kind) && !busy && <button className="ag-btn" aria-label={`Remove ${a.name}`} onClick={() => run(async () => c.patch({ agents: await rpc("agents.remove", { id: a.id }) }))}>Remove</button>}
      </div>
      {(s?.cmd || out) && <button className="ag-link" onClick={() => setDetails(!details)}>{details ? "Hide details" : "Show details"}</button>}
      {details && <pre className="ag-pre">{s?.cmd ? `$ ${s.cmd}\n` : ""}{out}</pre>}
      {a.docs && a.state !== "ready" && details && <a className="ag-link" href={a.docs} target="_blank" rel="noreferrer">Official instructions</a>}
      {a.canAddAccount && a.state === "ready" && details !== undefined && <AddAccount a={a} c={c} />}
      {error && <div className="ag-error" role="alert">{error}</div>}
    </li>
  );
}

function AddAccount({ a, c }: { a: AgentInfo; c: Companion }) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [run, busy, error] = useAction();
  if (!open) return <button className="ag-link" onClick={() => setOpen(true)}>Add another account</button>;
  return (
    <form className="ag-row" onSubmit={(e) => { e.preventDefault(); void run(async () => { c.patch({ agents: await rpc("agents.add", { kind: a.kind, label: label.trim() }) }); setOpen(false); setLabel(""); }); }}>
      <input className="ag-input ag-grow" autoFocus placeholder="Name, such as Work" aria-label="Account name" value={label} onChange={(e) => setLabel(e.target.value)} />
      <button className="ag-btn ag-btn--main" disabled={!label.trim() || busy}>Add</button>
      {error && <div className="ag-error" role="alert">{error}</div>}
    </form>
  );
}

export function Setup({ c, onDone }: { c: Companion; onDone: () => void }) {
  const [run, busy, error] = useAction();
  const [custom, setCustom] = useState<{ label: string; command: string } | null>(null);
  const todo = (c.agents ?? []).filter((a) => step(a)?.cmd && (a.state === "needs-sign-in" || a.state === "outdated"));
  return (
    <section className="ag-pad">
      <div className="ag-row"><h2 className="ag-h ag-grow">Agents</h2>
        <button className="ag-btn" disabled={busy} onClick={() => run(async () => c.patch({ agents: await rpc("agents.list", { refresh: true }) }))}>Check again</button>
        <button className="ag-btn" onClick={onDone}>Done</button></div>
      <p className="ag-dim">Chromo runs the agents installed on this computer with the sign-in you already use. It never reads or stores your logins.</p>
      {!c.agents ? <p className="ag-dim">Looking for agents…</p> : <ul className="ag-list">{c.agents.map((a) => <Row key={a.id} a={a} c={c} />)}</ul>}
      {todo.length > 1 && <button className="ag-btn" disabled={busy} onClick={() => run(async () => {
        for (const a of todo) await rpc("agents.setup", { id: a.id, action: step(a)!.action });
        c.patch({ agents: await rpc("agents.list", { refresh: true }) });
      })}>{busy ? "Setting up…" : `Set up all (${todo.length})`}</button>}
      {custom ? (
        <form className="ag-stack" onSubmit={(e) => { e.preventDefault(); const [command, ...args] = custom.command.trim().split(/\s+/); void run(async () => { c.patch({ agents: await rpc("agents.add", { command, args, label: custom.label.trim() }) }); setCustom(null); }); }}>
          <label className="ag-label">Name<input className="ag-input" value={custom.label} onChange={(e) => setCustom({ ...custom, label: e.target.value })} /></label>
          <label className="ag-label">Command<input className="ag-input" placeholder="my-agent acp" value={custom.command} onChange={(e) => setCustom({ ...custom, command: e.target.value })} /></label>
          <p className="ag-dim">It must support the Agent Client Protocol (ACP).</p>
          <div className="ag-row"><button className="ag-btn ag-btn--main" disabled={busy || !custom.label.trim() || !custom.command.trim()}>Add agent</button><button type="button" className="ag-btn" onClick={() => setCustom(null)}>Cancel</button></div>
        </form>
      ) : <button className="ag-link" onClick={() => setCustom({ label: "", command: "" })}>Add a different agent</button>}
      {error && <div className="ag-error" role="alert">{error}</div>}
    </section>
  );
}
