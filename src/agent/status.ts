import type { AgentInfo, Turn, VariantSet } from "../../companion/src/protocol";

type State = AgentInfo["state"] | Turn["tools"][number]["status"] | VariantSet["variants"][number]["status"];
type Dot = { variant: "success" | "warning" | "error" | "accent" | "neutral"; label: string; isPulsing?: boolean };

/** How each agent, tool and variant state looks. */
export const DOT: Record<State, Dot> = {
  ready: { variant: "success", label: "Ready" },
  done: { variant: "success", label: "Done" },
  applied: { variant: "success", label: "On the page now" },
  "needs-sign-in": { variant: "warning", label: "Needs sign-in" },
  outdated: { variant: "warning", label: "Outdated" },
  failed: { variant: "error", label: "Failed" },
  running: { variant: "accent", label: "Running", isPulsing: true },
  working: { variant: "accent", label: "Working", isPulsing: true },
  queued: { variant: "neutral", label: "Waiting" },
  unknown: { variant: "neutral", label: "Installed" },
  "not-installed": { variant: "neutral", label: "Not installed" },
};
