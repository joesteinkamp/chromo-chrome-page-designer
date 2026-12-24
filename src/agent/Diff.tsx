import type { TurnFile } from "../../companion/src/protocol";
import { Badge, Button } from "../ds";

const MARK = { added: "A", modified: "M", deleted: "D" } as const;

/** Unified diff, one collapsible block per file. */
export function Diff({ files, patch, onUndoFile }: { files: TurnFile[]; patch: string; onUndoFile?: (path: string) => void }) {
  const parts = new Map(patch.split(/^(?=diff --git )/m).filter(Boolean).map((p) => [p.match(/^\+\+\+ b\/(.+)$/m)?.[1] ?? p.match(/^--- a\/(.+)$/m)?.[1] ?? p.match(/ b\/(.+)$/m)?.[1] ?? "", p]));
  return (
    <div className="ag-diff">
      {files.map((f) => {
        const body = parts.get(f.path);
        const lines = body ? body.slice(Math.max(0, body.search(/^@@/m))).split("\n") : [];
        return (
          <details key={f.path} open={files.length === 1 && lines.length < 80}>
            <summary><span className={`ag-mark ag-mark--${f.status}`} title={f.status}>{MARK[f.status]}</span><span className="ag-path">{f.path}</span>{f.sensitive && <span title="This file can run commands or change how the project builds"><Badge variant="warning" label="Check" /></span>}
              {onUndoFile && <Button size="sm" variant="ghost" label="Undo" onClick={(e: React.MouseEvent) => { e.preventDefault(); onUndoFile(f.path); }} />}</summary>
            <pre className="ag-code">{lines.length && /^@@/.test(lines[0]) ? lines.slice(0, 600).map((l, i) => <span key={i} className={l[0] === "+" ? "add" : l[0] === "-" ? "del" : l[0] === "@" ? "at" : ""}>{l + "\n"}</span>) : "No text preview for this file."}</pre>
          </details>
        );
      })}
    </div>
  );
}
