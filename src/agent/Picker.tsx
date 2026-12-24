import { useEffect, useMemo, useRef, useState } from "react";
import type { AgentInfo } from "../../companion/src/protocol";
import { Button, Selector, StatusDot, TextInput } from "../ds";
import { ChevronDown } from "../panel/icons";
import { DOT } from "./status";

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
      <Button size="sm" variant="ghost" aria-expanded={open} endContent={<ChevronDown size={12} />} onClick={() => { setOpen(!open); setAt(value.agent); setQ(""); }}
        label={`${cur?.name ?? "Choose an agent"}${model ? ` · ${model.name}` : ""}${value.effort ? ` · ${value.effort}` : ""}`} />
      {open && (
        <div className="ag-pop">
          <TextInput size="sm" label="Search agents and models" isLabelHidden hasAutoFocus placeholder="Search agents and models" value={q} onChange={setQ} />
          <div className="ag-cols">
            {!q && <div className="ag-col">{agents.map((a) => (
              <button type="button" data-opt key={a.id} className={`ag-opt ${a.id === side?.id ? "is-on" : ""}`} onClick={() => setAt(a.id)}><StatusDot {...DOT[a.state]} />{a.name}</button>
            ))}</div>}
            <div className="ag-col">
              {!q && side && side.state !== "ready" && side.state !== "unknown" ? <button type="button" data-opt className="ag-opt" onClick={() => { setOpen(false); onSetup(); }}>Set up {side.name}…</button>
                : models.map(({ a, m }) => <button type="button" data-opt key={`${a.id}/${m?.id}`} className={`ag-opt ${a.id === value.agent && m?.id === value.model ? "is-on" : ""}`} onClick={() => choose(a, m)}>{q ? `${a.name}: ` : ""}{m?.name ?? "Default model"}</button>)}
              {!!model?.efforts?.length && side?.id === value.agent && !q && <Selector size="sm" width="100%" label="Effort" value={value.effort ?? "default"} onChange={(x) => onChange({ ...value, effort: x === "default" ? undefined : x })} options={[{ value: "default", label: "Default" }, ...model.efforts.map((x) => ({ value: x, label: x }))]} />}
            </div>
          </div>
          <Button size="sm" variant="ghost" label="Manage agents" onClick={() => { setOpen(false); onSetup(); }} />
        </div>
      )}
    </div>
  );
}
