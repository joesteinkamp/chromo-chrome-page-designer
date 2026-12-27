import { WINDOWS } from "../exec.js";

export type PermissionMode = "supervised" | "acceptEdits" | "auto" | "full";

export type AgentEvent =
  | { type: "text"; text: string }
  | { type: "tool"; id: string; title: string; kind: string; status: "running" | "done" | "failed" }
  | { type: "permission"; id: string; title: string; detail?: string; options: Array<{ id: string; label: string; allow: boolean }> }
  | { type: "note"; text: string };

export interface StartArgs {
  cwd: string;
  mode: PermissionMode;
  model?: string;
  effort?: string;
  /** Resume this agent's own earlier session */
  resume?: string;
  mcp?: { url: string; token: string };
  env?: Record<string, string>;
  emit: (e: AgentEvent) => void;
}

export interface AgentSession {
  /** The agent's own id, used to resume later */
  sessionId(): string | undefined;
  prompt(text: string, images?: Array<{ mime: string; base64: string }>): Promise<{ stop: "done" | "cancelled" }>;
  respond(permissionId: string, optionId: string): void;
  cancel(): void;
  close(): void;
}

export interface ModelInfo { id: string; name: string; efforts?: string[] }

export interface AgentDriver {
  kind: string;
  name: string;
  command: string;
  /** Another name the CLI may use, trusted only if `verify` passes */
  fallback?: string;
  minVersion: string;
  modes: PermissionMode[];
  /** Shown to the user, and run only when they click */
  install: { mac?: string[]; linux?: string[]; windows?: string[]; docs: string };
  login: string[];
  update?: string[];
  /** Variable that points the CLI at a separate account folder, if it has one */
  accountEnv?: string;
  /** null = could not tell without starting a session */
  signedIn(bin: string, env?: Record<string, string>): Promise<boolean | null>;
  /** True if this binary really is this agent (several install `agent`) */
  verify?(bin: string): Promise<boolean>;
  models(bin: string, env?: Record<string, string>): Promise<ModelInfo[]>;
  start(bin: string, args: StartArgs): Promise<AgentSession>;
}

/** Files that run code on the developer's machine. Always confirmed. */
export const SENSITIVE = /(^|\/)(package\.json|chromo\.config\.json|\.npmrc|\.pnpmfile\.cjs|(vite|next|nuxt|astro|svelte|webpack|rollup|postcss|tailwind|babel|metro|vitest|jest|eslint)\.config\.[cm]?[jt]s|\.husky\/.*|\.git\/.*|\.githooks\/.*|\.env(\..*)?|Makefile|(docker-)?compose.*\.ya?ml|Dockerfile|\.claude\/.*|\.codex\/.*|\.vscode\/tasks\.json)$/;
export const isSensitive = (p: string, windows = WINDOWS) => {
  const s = p.replace(/\\/g, "/");
  if (!windows) return SENSITIVE.test(s);
  const parts = s.toLowerCase().split("/").map((x) => x.replace(/:.*$/, "").replace(/[. ]+$/, ""));
  return parts.some((x) => /~\d/.test(x)) || new RegExp(SENSITIVE.source, "i").test(parts.join("/"));
};
