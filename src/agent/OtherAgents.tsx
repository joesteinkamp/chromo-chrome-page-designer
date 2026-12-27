import { useState } from "react";
import { Button, Collapsible, Notice } from "../ds";
import { mcpPrompt, onWindows } from "./setup-prompt";
import { useAction } from "./store";

/** Adds Page Designer to an agent people use elsewhere, such as in a terminal or an editor. */
export function OtherAgents() {
  const [copied, setCopied] = useState(false);
  const [run, , error] = useAction();
  return (
    <Collapsible defaultIsOpen={false} trigger="Use Page Designer from other agents">
      <div className="ag-stack">
        <p>In your terminal or editor, your agent can see what you selected and edited here, and try changes on the page. Paste this prompt into it once.</p>
        <Button size="sm" label={copied ? "Copied" : "Copy connect prompt"} onClick={() => run(async () => { await navigator.clipboard.writeText(mcpPrompt(chrome.runtime.id, onWindows())); setCopied(true); setTimeout(() => setCopied(false), 2000); })} />
        <p className="ag-dim">It works while this panel or the canvas is open. Everything stays on this computer, except what your agent sends to its own service.</p>
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Collapsible>
  );
}
