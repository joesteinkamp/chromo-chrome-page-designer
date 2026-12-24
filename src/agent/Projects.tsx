import { useCallback, useEffect, useState } from "react";
import { app, type CompanionStatus, type HelperState } from "../shared/app";
import { useAction } from "./store";

/** Choose a project to work on, or set up this computer the first time. */
export function Projects({ status, onBack }: { status: CompanionStatus; onBack?: () => void }) {
  const [h, setH] = useState<HelperState | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  const [run, busy, error] = useAction();
  const look = useCallback(() => app("helper.status", {}).then(setH, () => setH((o) => o ?? { state: "missing", projects: [] })), []);
  const ready = h?.state === "ready";
  // Moves on by itself once the command has finished in the terminal.
  useEffect(() => { void look(); if (ready) return; const t = setInterval(() => { if (!document.hidden) void look(); }, 2000); return () => clearInterval(t); }, [look, ready, status.state, status.path]);
  if (!h) return <p className="ag-pad ag-dim">Looking for your projects…</p>;
  const start = (path: string) => run(async () => { setStarting(path); try { await app("helper.start", { path }); onBack?.(); } finally { setStarting(null); } });
  if (!ready) return <SetUp old={h.state === "outdated"} status={status} onBack={onBack} />;
  const list = h.projects;
  return (
    <div className="ag-pad ag-stack">
      <div className="ag-row"><h2 className="ag-h ag-grow">Projects</h2>{onBack && <button className="ag-link" onClick={onBack}>Back</button>}</div>
      {!list.length && <p>Add the folder that holds your site's code. Agents will change the files in it.</p>}
      {list.length > 0 && <ul className="ag-list">{list.map((p) => (
        <li key={p.path} className="ag-agent"><div className="ag-row">
          <div className="ag-grow" title={p.path}><b>{p.name}</b><div className="ag-dim">{starting === p.path ? "Opening…" : p.missing ? "Folder not found" : p.running ? "Running" : p.path}</div></div>
          {!p.running && <button className="ag-link" disabled={busy} aria-label={`Remove ${p.name} from this list`} onClick={() => run(async () => setH(await app("helper.remove", { path: p.path })))}>Remove</button>}
          {!p.missing && <button className="ag-btn ag-btn--main" disabled={busy} aria-label={`Open ${p.name}`} onClick={() => void start(p.path)}>Open</button>}
        </div></li>))}</ul>}
      <button className={`ag-btn ${list.length ? "" : "ag-btn--main"}`} disabled={busy} onClick={() => run(async () => {
        const r = await app("helper.add", {}); setH(r);
        if (r.added) { setStarting(r.added); try { await app("helper.start", { path: r.added }); onBack?.(); } finally { setStarting(null); } }
      })}>{busy && !starting ? "Choose a folder…" : "Add a project"}</button>
      {error && <div className="ag-error" role="alert">{error}</div>}
    </div>
  );
}

function SetUp({ old, status, onBack }: { old: boolean; status: CompanionStatus; onBack?: () => void }) {
  const command = `npx chromo@latest setup ${chrome.runtime.id}`;
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState("");
  const [run, busy, error] = useAction();
  const wrong = status.state === "wrong-code";
  return (
    <div className="ag-pad ag-stack">
      <div className="ag-row"><h2 className="ag-h ag-grow">{old ? "Update the helper" : "Set up agents"}</h2>{onBack && <button className="ag-link" onClick={onBack}>Back</button>}</div>
      <p>{old ? "Page Designer was updated, so its helper needs an update too." : "You do this once on this computer. After that, you open projects from here."}</p>
      <ol className="ag-steps"><li>Open the Terminal app.</li><li>Paste this command and press Return:<pre className="ag-pre">{command}</pre>
        <button className="ag-btn ag-btn--main" onClick={() => void navigator.clipboard.writeText(command).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); })}>{copied ? "Copied" : "Copy command"}</button></li><li>Come back here when it says Done.</li></ol>
      <p className="ag-dim">You need <a className="ag-link" href="https://nodejs.org" target="_blank" rel="noreferrer">Node.js</a> 20 or later. Reviewers who only comment can skip this.</p>
      <details open={wrong || undefined}><summary className="ag-dim">Start it from a terminal each time instead</summary>
        <form className="ag-stack" onSubmit={(e) => { e.preventDefault(); void run(() => app("companion.pair", { code })); }}>
          <p>Run <code>npx chromo</code> in your project folder. {status.state === "searching" ? "This connects by itself." : "Paste the code it prints."}</p>
          <input className="ag-input" type="password" autoComplete="off" aria-label="Pairing code" placeholder="Pairing code" value={code} onChange={(e) => setCode(e.target.value)} />
          <button className="ag-btn" disabled={busy || !code.trim()}>{busy ? "Connecting…" : "Connect"}</button>
          {(error || wrong) && <div className="ag-error" role="alert">{error || "That code does not match. Copy it again from the terminal where npx chromo is running."}</div>}
        </form></details>
    </div>
  );
}
