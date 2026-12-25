import type { TurnFile } from "../../companion/src/protocol";
import { Badge, Button } from "../ds";

const MARK = { added: "A", modified: "M", deleted: "D" } as const;

/** Unified diff, one collapsible block per file. */
export function Diff({ files, patch, onUndoFile, open }: { open?: boolean; files: TurnFile[]; patch: string; onUndoFile?: (path: string) => void }) {
  const parts = new Map(patch.split(/^(?=diff --git )/m).filter(Boolean).map((p) => [p.match(/^\+\+\+ b\/(.+)$/m)?.[1] ?? p.match(/^--- a\/(.+)$/m)?.[1] ?? p.match(/ b\/(.+)$/m)?.[1] ?? "", p]));
  return (
    <div className="ag-diff">
      {files.map((f) => {
        const body = parts.get(f.path);
        const at = body?.search(/^@@/m) ?? -1;
        // Line numbers and Git's notes mean little here. A gap marks skipped lines.
        const lines = at < 0 ? [] : body!.slice(at).trimEnd().split("\n").slice(1).filter((l) => l[0] !== "\\").map((l) => (l.startsWith("@@") ? "@⋯" : l));
        return (
          <details key={f.path} open={open && files.length === 1 && lines.length < 80}>
            <summary><span className={`ag-mark ag-mark--${f.status}`} title={f.status}>{MARK[f.status]}</span><span className="ag-path">{f.path}</span>{f.sensitive && <span title="This file can run commands or change how the project builds"><Badge variant="warning" label="Check" /></span>}
              {onUndoFile && <Button size="sm" variant="ghost" label="Undo" onClick={(e: React.MouseEvent) => { e.preventDefault(); onUndoFile(f.path); }} />}</summary>
            <pre className="ag-code">{lines.length ? lines.slice(0, 600).map((l, i) => <span key={i} className={l[0] === "+" ? "add" : l[0] === "-" ? "del" : l[0] === "@" ? "at" : ""}>{(l[0] === "@" ? l.slice(1) : l) + "\n"}</span>) : "No text preview for this file."}</pre>
          </details>
        );
      })}
    </div>
  );
}
