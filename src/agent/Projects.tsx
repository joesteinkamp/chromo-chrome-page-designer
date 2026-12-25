import { useCallback, useEffect, useRef, useState } from "react";
import { app, type CompanionStatus, type HelperState } from "../shared/app";
import { Button, Collapsible, Heading, Link, Notice, Spinner, TextInput } from "../ds";
import { OtherAgents } from "./OtherAgents";
import { setupCommand, setupPrompt } from "./setup-prompt";
import { useAction } from "./store";

/** Choose a project to work on, or set up this computer the first time. */
export function Projects({ status, onBack }: { status: CompanionStatus; onBack?: () => void }) {
  const [h, setH] = useState<HelperState | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  const [run, busy, error] = useAction();
  const look = useCallback(() => app("helper.status", {}).then(setH, () => setH((o) => o ?? { state: "missing", projects: [] })), []);
  const ready = h?.state === "ready";
  // Moves on by itself once the agent has finished.
  useEffect(() => { void look(); if (ready) return; const t = setInterval(() => { if (!document.hidden) void look(); }, 2000); return () => clearInterval(t); }, [look, ready, status.state, status.path]);
  const start = (path: string) => run(async () => { setStarting(path); try { await app("helper.start", { path }); onBack?.(); } finally { setStarting(null); } });
  // Setup just finished here, so open the project it added.
  const waited = useRef(false);
  useEffect(() => {
    if (h && !ready) waited.current = true;
    else if (ready && waited.current) { waited.current = false; const p = h.projects.find((x) => !x.missing); if (p && status.state !== "connected") void start(p.path); }
  }, [h]);
  if (!h) return <div className="ag-pad"><Spinner size="sm" label="Looking for your projects…" /></div>;
  if (!ready) return <SetUp old={h.state === "outdated"} status={status} onBack={onBack} />;
  const list = h.projects;
  return (
    <div className="ag-pad ag-stack">
      <div className="ag-row"><Heading level={2} className="ag-grow">Projects</Heading>{onBack && <Button size="sm" variant="ghost" label="Back" onClick={onBack} />}</div>
      {!list.length && <p>Choose the folder that holds your site's code. Agents can read and change the files in it.</p>}
      {list.length > 0 && <ul className="ag-list">{list.map((p) => (
        <li key={p.path} className="ag-agent"><div className="ag-row">
          <div className="ag-grow" title={p.path}><b>{p.name}</b><div className="ag-dim">{starting === p.path ? "Opening…" : p.missing ? "Folder not found" : p.running ? "Running" : p.path}</div></div>
          {!p.running && <Button size="sm" variant="ghost" label={`Remove ${p.name} from this list`} isDisabled={busy} onClick={() => run(async () => setH(await app("helper.remove", { path: p.path })))}>Remove</Button>}
          {!p.missing && <Button size="sm" variant="primary" label={`Open ${p.name}`} isDisabled={busy} onClick={() => void start(p.path)}>Open</Button>}
        </div></li>))}</ul>}
      <Button size="sm" variant={list.length ? "secondary" : "primary"} label={busy && !starting ? "Choose a folder…" : "Add a project"} isDisabled={busy} onClick={() => run(async () => {
        const r = await app("helper.add", {}); setH(r);
        if (r.added) { setStarting(r.added); try { await app("helper.start", { path: r.added }); onBack?.(); } finally { setStarting(null); } }
      })} />
      {error && <Notice tone="error">{error}</Notice>}
      <OtherAgents />
    </div>
  );
}

const windows = /Win/.test(navigator.platform);

function SetUp({ old, status, onBack }: { old: boolean; status: CompanionStatus; onBack?: () => void }) {
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState("");
  const [run, busy, error] = useAction();
  const [copy, , copyError] = useAction();
  const wrong = status.state === "wrong-code";
  const prompt = setupPrompt(chrome.runtime.id, old);
  return (
    <div className="ag-pad ag-stack">
      <div className="ag-row"><Heading level={2} className="ag-grow">{old ? "Update needed" : "Let agents edit your site"}</Heading>{onBack && <Button size="sm" variant="ghost" label="Back" onClick={onBack} />}</div>
      {windows ? <p>Point at your page, say what to change, and an agent changes the real code. Start it from your project folder with the steps below.</p> : <>
        <p>{old ? "Page Designer has a new version. Paste this prompt into your coding agent and it updates the rest." : "Point at your page, say what to change, and an agent changes the real code. To set it up, paste this prompt into the coding agent you already use, such as Claude Code or Codex."}</p>
        <Button variant="primary" label={copied ? "Copy again" : "Copy prompt"} onClick={() => copy(async () => { await navigator.clipboard.writeText(prompt).catch(() => { throw new Error("The prompt could not be copied. Open See the prompt and copy it from there."); }); setCopied(true); })} />
        {copyError && <Notice tone="error">{copyError}</Notice>}
        {copied ? <div role="status" className="ag-stack"><p><b>Copied.</b> Paste it into your agent, best in your website's folder.</p><div className="ag-row ag-dim"><Spinner size="sm" aria-label="Waiting" />Waiting for your agent to finish…</div></div>
          : !old && <p className="ag-dim">You do this once. If you only leave comments, you can skip it.</p>}
        <Collapsible defaultIsOpen={false} trigger="See the prompt"><pre className="ag-pre">{prompt}</pre></Collapsible>
      </>}
      <Collapsible key={String(wrong)} defaultIsOpen={wrong || windows} trigger={windows ? "Start from a terminal" : "Do it yourself in a terminal"}>
        <div className="ag-stack">
          {!windows && <div>Set up once, with <Link href="https://nodejs.org" target="_blank" rel="noreferrer">Node.js</Link> 20 or later:<pre className="ag-pre">{setupCommand(chrome.runtime.id)}</pre></div>}
          <form className="ag-stack" onSubmit={(e) => { e.preventDefault(); void run(() => app("companion.pair", { code })); }}>
            <p>{windows ? "Run" : "Or skip setup and run"} <code>npx chromo</code> in your project folder each time. {status.state === "searching" ? "This connects by itself." : "Paste the code it prints."}</p>
            <TextInput size="sm" label="Pairing code" isLabelHidden type="password" autoComplete="off" placeholder="Pairing code" value={code} onChange={setCode} />
            <Button type="submit" size="sm" label={busy ? "Connecting…" : "Connect"} isDisabled={busy || !code.trim()} />
            {(error || wrong) && <Notice tone="error">{error || "That code does not match. Copy it again from the terminal where npx chromo is running."}</Notice>}
          </form>
        </div></Collapsible>
    </div>
  );
}
