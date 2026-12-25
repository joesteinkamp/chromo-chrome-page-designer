import { useState } from "react";
import type { AgentInfo } from "../../companion/src/protocol";
import { rpc } from "../shared/app";
import { Button, Collapsible, Heading, Link, Notice, Spinner, StatusDot, TextInput } from "../ds";
import { OtherAgents } from "./OtherAgents";
import { DOT } from "./status";
import { useAction, type Companion } from "./store";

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
        <StatusDot {...DOT[a.state]} />
        <div className="ag-grow"><b>{a.name}</b><div className="ag-dim">{DOT[a.state].label}{a.version ? ` · ${a.version}` : ""}{a.state === "outdated" && a.minVersion ? ` (needs ${a.minVersion})` : ""}</div></div>
        {busy ? <Button size="sm" label="Cancel" onClick={() => void rpc("agents.cancelSetup", { id: a.id })} />
          : s?.cmd ? <Button size="sm" variant="primary" label={`${s.label} ${a.name}`} tooltip={`Runs ${s.cmd}`} onClick={go}>{s.label}</Button> : null}
        {(a.custom || a.id !== a.kind) && !busy && <Button size="sm" label={`Remove ${a.name}`} onClick={() => run(async () => c.patch({ agents: await rpc("agents.remove", { id: a.id }) }))}>Remove</Button>}
      </div>
      {(out || (error && s?.cmd)) && <Button size="sm" variant="ghost" label={details ? "Hide details" : "Show details"} onClick={() => setDetails(!details)} />}
      {details && <pre className="ag-pre">{s?.cmd ? `$ ${s.cmd}\n` : ""}{out}</pre>}
      {a.docs && a.state !== "ready" && (details || !s?.cmd) && <Link href={a.docs} target="_blank" rel="noreferrer">Official instructions</Link>}
      {error && <Notice tone="error">{error}</Notice>}
    </li>
  );
}

/** A second sign-in for an agent, such as work and personal. */
function AddAccount({ a, c }: { a: AgentInfo; c: Companion }) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [run, busy, error] = useAction();
  if (!open) return <Button size="sm" variant="ghost" label={`Add another ${a.name} account`} onClick={() => setOpen(true)} />;
  return (
    <form className="ag-row" onSubmit={(e) => { e.preventDefault(); void run(async () => { c.patch({ agents: await rpc("agents.add", { kind: a.kind, label: label.trim() }) }); setOpen(false); setLabel(""); }); }}>
      <TextInput size="sm" label="Account name" isLabelHidden hasAutoFocus placeholder="Name, such as Work" value={label} onChange={setLabel} width="100%" />
      <Button type="submit" size="sm" variant="primary" label="Add" isDisabled={!label.trim() || busy} />
      {error && <Notice tone="error">{error}</Notice>}
    </form>
  );
}

export function Setup({ c, onDone }: { c: Companion; onDone: () => void }) {
  const [run, busy, error] = useAction();
  const [custom, setCustom] = useState<{ label: string; command: string } | null>(null);
  const all = c.agents ?? [], here = all.filter((a) => a.state !== "not-installed"), rest = all.filter((a) => a.state === "not-installed");
  const more = all.filter((a) => a.canAddAccount && a.state === "ready");
  const todo = (c.agents ?? []).filter((a) => step(a)?.cmd && (a.state === "needs-sign-in" || a.state === "outdated"));
  return (
    <section className="ag-pad ag-stack">
      <div className="ag-row"><Heading level={2} className="ag-grow">Agents</Heading>
        <Button size="sm" label="Check again" isDisabled={busy} onClick={() => run(async () => c.patch({ agents: await rpc("agents.list", { refresh: true }) }))} />
        <Button size="sm" label="Done" onClick={onDone} /></div>
      <p className="ag-dim">Page Designer uses the agents on this computer, signed in as you. It never reads or stores your logins.</p>
      {!c.agents ? <Spinner size="sm" label="Looking for agents…" /> : here.length ? <ul className="ag-list">{here.map((a) => <Row key={a.id} a={a} c={c} />)}</ul> : <p>No agents found yet. Install one to begin.</p>}
      {todo.length > 1 && <Button size="sm" label={busy ? "Setting up…" : `Set up all (${todo.length})`} isDisabled={busy} onClick={() => run(async () => {
        for (const a of todo) await rpc("agents.setup", { id: a.id, action: step(a)!.action });
        c.patch({ agents: await rpc("agents.list", { refresh: true }) });
      })} />}
      {c.agents && <Collapsible key={String(!here.length)} defaultIsOpen={!here.length} trigger={here.length ? "Add more agents" : "Agents you can install"}><div className="ag-stack">
      {rest.length > 0 && <ul className="ag-list">{rest.map((a) => <Row key={a.id} a={a} c={c} />)}</ul>}
      {more.map((a) => <AddAccount key={a.id} a={a} c={c} />)}
      {custom ? (
        <form className="ag-stack" onSubmit={(e) => { e.preventDefault(); const [command, ...args] = custom.command.trim().split(/\s+/); void run(async () => { c.patch({ agents: await rpc("agents.add", { command, args, label: custom.label.trim() }) }); setCustom(null); }); }}>
          <TextInput size="sm" label="Name" value={custom.label} onChange={(v) => setCustom({ ...custom, label: v })} />
          <TextInput size="sm" label="Command" placeholder="my-agent acp" value={custom.command} onChange={(v) => setCustom({ ...custom, command: v })} />
          <p className="ag-dim">It must support the Agent Client Protocol (ACP).</p>
          <div className="ag-row"><Button type="submit" size="sm" variant="primary" label="Add agent" isDisabled={busy || !custom.label.trim() || !custom.command.trim()} /><Button size="sm" label="Cancel" onClick={() => setCustom(null)} /></div>
        </form>
      ) : <Button size="sm" variant="ghost" label="Add a different agent" onClick={() => setCustom({ label: "", command: "" })} />}
      </div></Collapsible>}
      {error && <Notice tone="error">{error}</Notice>}
      <OtherAgents />
    </section>
  );
}
