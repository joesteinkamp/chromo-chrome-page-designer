/** Live companion state for any extension page. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentInfo, PermissionAsk, ProjectInfo, Thread, VariantSet } from "../../companion/src/protocol";
import { app, onApp, rpc, type CompanionStatus } from "../shared/app";

export interface CompanionState {
  status: CompanionStatus;
  project: ProjectInfo | null;
  agents: AgentInfo[] | null;
  threads: Thread[];
  asks: PermissionAsk[];
  variants: VariantSet[];
  setupOutput: Record<string, string>;
}
const EMPTY: CompanionState = { status: { state: "searching", projects: [] }, project: null, agents: null, threads: [], asks: [], variants: [], setupOutput: {} };

export function useCompanion() {
  const [s, set] = useState(EMPTY);
  // A list asked for earlier must not replace one a later action brought back.
  const agentsGen = useRef(0);
  const patch = useCallback((p: Partial<CompanionState> | ((s: CompanionState) => Partial<CompanionState>)) => {
    if (typeof p !== "function" && "agents" in p) agentsGen.current++;
    set((o) => ({ ...o, ...(typeof p === "function" ? p(o) : p) }));
  }, []);
  const load = useCallback(async () => {
    const [project, threads, variants] = await Promise.all([rpc("project.info", {}), rpc("chat.threads", {}), rpc("variants.list", {})]);
    patch({ project, threads, variants });
    const gen = agentsGen.current;
    const agents = await rpc("agents.list", {});
    if (agentsGen.current === gen) patch({ agents });
  }, [patch]);

  useEffect(() => {
    let path: string | undefined;
    const onStatus = (status: CompanionStatus) => {
      patch({ status });
      if (status.state !== "connected") { path = undefined; patch({ project: null, asks: [], agents: null }); }
      else if (status.path !== path) { path = status.path; patch({ agents: null }); void load().catch(() => {}); }
    };
    const off = onApp((e) => {
      if (e.event === "status") onStatus(e.data);
      if (e.event !== "companion") return;
      const c = e.data;
      switch (c.event) {
        case "project": patch({ project: c.data }); break;
        case "thread": patch((o) => ({ threads: o.threads.some((t) => t.id === c.data.id) ? o.threads.map((t) => (t.id === c.data.id ? c.data : t)) : [...o.threads, c.data] })); break;
        case "text": patch((o) => ({ threads: o.threads.map((t) => (t.id !== c.data.thread ? t : { ...t, turns: t.turns.map((x) => (x.id === c.data.turn ? { ...x, text: x.text + c.data.text } : x)) })) })); break;
        case "permission": patch((o) => ({ asks: [...o.asks.filter((a) => a.id !== c.data.id), c.data] })); break;
        case "permission-done": patch((o) => ({ asks: o.asks.filter((a) => a.id !== c.data.id) })); break;
        case "variants": patch({ variants: c.data }); break;
        case "setup-output": patch((o) => ({ setupOutput: { ...o.setupOutput, [c.data.id]: ((o.setupOutput[c.data.id] ?? "") + c.data.text).slice(-8000) } })); break;
      }
    });
    app("companion.status", {}).then(onStatus, () => {});
    return off;
  }, [load, patch]);
  return { ...s, patch };
}
export type Companion = ReturnType<typeof useCompanion>;

/** Run an action once at a time, keeping its error for display. */
export function useAction(): [run: (fn: () => Promise<unknown>) => Promise<boolean>, busy: boolean, error: string, clear: () => void] {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const now = useRef(false);
  const run = useCallback(async (fn: () => Promise<unknown>) => {
    if (now.current) return false;
    now.current = true; setBusy(true); setError("");
    try { await fn(); return true; } catch (e) { setError((e as Error).message); return false; }
    finally { now.current = false; setBusy(false); }
  }, []);
  return [run, busy, error, useCallback(() => setError(""), [])];
}
