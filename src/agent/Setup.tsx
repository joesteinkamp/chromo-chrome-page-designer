import { useState } from "react";
import type { AgentInfo } from "../../companion/src/protocol";
import { rpc } from "../shared/app";
import { Button, Heading, Link, Notice, Spinner, StatusDot, TextInput } from "../ds";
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
          : s?.cmd ? <Button size="sm" variant="primary" label={s.label} onClick={go} /> : null}
        {(a.custom || a.id !== a.kind) && !busy && <Button size="sm" label={`Remove ${a.name}`} onClick={() => run(async () => c.patch({ agents: await rpc("agents.remove", { id: a.id }) }))}>Remove</Button>}
      </div>
      {(s?.cmd || out) && <Button size="sm" variant="ghost" label={details ? "Hide details" : "Show details"} onClick={() => setDetails(!details)} />}
      {details && <pre className="ag-pre">{s?.cmd ? `$ ${s.cmd}\n` : ""}{out}</pre>}
      {a.docs && a.state !== "ready" && details && <Link href={a.docs} target="_blank" rel="noreferrer">Official instructions</Link>}
      {a.canAddAccount && a.state === "ready" && <AddAccount a={a} c={c} />}
      {error && <Notice tone="error">{error}</Notice>}
    </li>
  );
}

function AddAccount({ a, c }: { a: AgentInfo; c: Companion }) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [run, busy, error] = useAction();
  if (!open) return <Button size="sm" variant="ghost" label="Add another account" onClick={() => setOpen(true)} />;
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
  const todo = (c.agents ?? []).filter((a) => step(a)?.cmd && (a.state === "needs-sign-in" || a.state === "outdated"));
  return (
    <section className="ag-pad ag-stack">
      <div className="ag-row"><Heading level={2} className="ag-grow">Agents</Heading>
        <Button size="sm" label="Check again" isDisabled={busy} onClick={() => run(async () => c.patch({ agents: await rpc("agents.list", { refresh: true }) }))} />
        <Button size="sm" label="Done" onClick={onDone} /></div>
      <p className="ag-dim">Chromo runs the agents installed on this computer with the sign-in you already use. It never reads or stores your logins.</p>
      {!c.agents ? <Spinner size="sm" label="Looking for agents…" /> : <ul className="ag-list">{c.agents.map((a) => <Row key={a.id} a={a} c={c} />)}</ul>}
      {todo.length > 1 && <Button size="sm" label={busy ? "Setting up…" : `Set up all (${todo.length})`} isDisabled={busy} onClick={() => run(async () => {
        for (const a of todo) await rpc("agents.setup", { id: a.id, action: step(a)!.action });
        c.patch({ agents: await rpc("agents.list", { refresh: true }) });
      })} />}
      {custom ? (
        <form className="ag-stack" onSubmit={(e) => { e.preventDefault(); const [command, ...args] = custom.command.trim().split(/\s+/); void run(async () => { c.patch({ agents: await rpc("agents.add", { command, args, label: custom.label.trim() }) }); setCustom(null); }); }}>
          <TextInput size="sm" label="Name" value={custom.label} onChange={(v) => setCustom({ ...custom, label: v })} />
          <TextInput size="sm" label="Command" placeholder="my-agent acp" value={custom.command} onChange={(v) => setCustom({ ...custom, command: v })} />
          <p className="ag-dim">It must support the Agent Client Protocol (ACP).</p>
          <div className="ag-row"><Button type="submit" size="sm" variant="primary" label="Add agent" isDisabled={busy || !custom.label.trim() || !custom.command.trim()} /><Button size="sm" label="Cancel" onClick={() => setCustom(null)} /></div>
        </form>
      ) : <Button size="sm" variant="ghost" label="Add a different agent" onClick={() => setCustom({ label: "", command: "" })} />}
      {error && <Notice tone="error">{error}</Notice>}
    </section>
  );
}
