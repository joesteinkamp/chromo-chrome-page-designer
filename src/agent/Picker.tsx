import { useEffect, useMemo, useRef, useState } from "react";
import type { AgentInfo } from "../../companion/src/protocol";

export interface Choice { agent: string; model?: string; effort?: string }

/** Agents on the left, their models and effort on the right. */
export function Picker({ agents, value, onChange, onSetup }: { agents: AgentInfo[]; value: Choice; onChange: (c: Choice) => void; onSetup: () => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(value.agent);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!open) return; const l = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }; document.addEventListener("mousedown", l); return () => document.removeEventListener("mousedown", l); }, [open]);
  const cur = agents.find((a) => a.id === value.agent);
  const model = cur?.models.find((m) => m.id === value.model);
  const side = agents.find((a) => a.id === at) ?? cur ?? agents[0];
  const models = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (n ? agents : side ? [side] : []).flatMap((a) => [{ a, m: null as AgentInfo["models"][number] | null }, ...a.models.map((m) => ({ a, m }))])
      .filter(({ a, m }) => !n || `${a.name} ${m?.name ?? "default"}`.toLowerCase().includes(n));
  }, [q, agents, side]);
  const choose = (a: AgentInfo, m: AgentInfo["models"][number] | null) => { onChange({ agent: a.id, model: m?.id, effort: m?.efforts?.includes(value.effort ?? "") ? value.effort : undefined }); if (!m?.efforts?.length) setOpen(false); };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { setOpen(false); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const all = [...(box.current?.querySelectorAll<HTMLElement>("[data-opt]") ?? [])];
    const i = all.indexOf(document.activeElement as HTMLElement);
    all[(i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
  };
  return (
    <div className="ag-pick" ref={box} onKeyDown={keys}>
      <button type="button" className="ag-chip" aria-expanded={open} onClick={() => { setOpen(!open); setAt(value.agent); setQ(""); }}>
        {cur?.name ?? "Choose an agent"}{model ? ` · ${model.name}` : ""}{value.effort ? ` · ${value.effort}` : ""} ▾
      </button>
      {open && (
        <div className="ag-pop">
          <input className="ag-input" autoFocus placeholder="Search agents and models" aria-label="Search agents and models" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="ag-cols">
            {!q && <div className="ag-col">{agents.map((a) => (
              <button type="button" data-opt key={a.id} className={`ag-opt ${a.id === side?.id ? "is-on" : ""}`} onClick={() => setAt(a.id)}><span className={`ag-dot ag-dot--${a.state}`} />{a.name}</button>
            ))}</div>}
            <div className="ag-col">
              {!q && side && side.state !== "ready" && side.state !== "unknown" ? <button type="button" data-opt className="ag-opt" onClick={() => { setOpen(false); onSetup(); }}>Set up {side.name}…</button>
                : models.map(({ a, m }) => <button type="button" data-opt key={`${a.id}/${m?.id}`} className={`ag-opt ${a.id === value.agent && m?.id === value.model ? "is-on" : ""}`} onClick={() => choose(a, m)}>{q ? `${a.name}: ` : ""}{m?.name ?? "Default model"}</button>)}
              {!!model?.efforts?.length && side?.id === value.agent && !q && <label className="ag-label">Effort<select className="ag-input" value={value.effort ?? ""} onChange={(e) => onChange({ ...value, effort: e.target.value || undefined })}><option value="">Default</option>{model.efforts.map((x) => <option key={x}>{x}</option>)}</select></label>}
            </div>
          </div>
          <button type="button" className="ag-link" onClick={() => { setOpen(false); onSetup(); }}>Manage agents</button>
        </div>
      )}
    </div>
  );
}
