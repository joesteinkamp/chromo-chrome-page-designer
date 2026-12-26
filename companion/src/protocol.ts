/** Messages between the extension and the companion. Types only. */
import type { CanvasDoc, CanvasOp } from "./canvas-model.js";
import type { CommentEvent } from "./comments-model.js";

export const PORTS = [47620, 47621, 47622, 47623, 47624, 47625] as const;

export type PermissionMode = "supervised" | "acceptEdits" | "auto" | "full";

export interface AgentInfo {
  id: string;
  kind: string;
  name: string;
  state: "ready" | "needs-sign-in" | "outdated" | "not-installed" | "unknown";
  version?: string;
  minVersion?: string;
  modes: PermissionMode[];
  models: Array<{ id: string; name: string; efforts?: string[] }>;
  docs?: string;
  /** Exact commands, shown under "Show details" */
  installCommand?: string;
  loginCommand?: string;
  updateCommand?: string;
  canAddAccount: boolean;
  custom?: boolean;
}

export interface WorkspaceInfo {
  id: string;
  kind: "checkout" | "after" | "variant";
  label: string;
  path: string;
  server: { status: "starting" | "running" | "stopped" | "failed"; url?: string; owned: boolean; error?: string };
}

export interface ProjectInfo {
  name: string;
  path: string;
  isGit: boolean;
  devCommand: string | null;
  /** From chromo.config.json: runs in the separate copy before its server starts */
  setupCommand?: string | null;
  /** chromo.config.json is being ignored, and why */
  configError?: string;
  /** The user must agree before a new or changed command runs */
  needsConsent: boolean;
  envFiles: string[];
  mode: "none" | "worktree" | "inplace";
  workspaces: WorkspaceInfo[];
  /** Where agents edit now */
  active: string;
  canvases: string[];
  remote: string | null;
  identity: string | null;
  leftovers: string[];
  /** Started by the extension, so it can also be stopped from there */
  managed: boolean;
}

export interface TurnFile { path: string; status: "added" | "modified" | "deleted"; sensitive: boolean }

export interface Turn {
  id: string;
  prompt: string;
  agent: string;
  text: string;
  tools: Array<{ id: string; title: string; status: "running" | "done" | "failed" }>;
  status: "running" | "done" | "cancelled" | "failed" | "undone";
  error?: string;
  files: TurnFile[];
  patch?: string;
  workspace: string;
}

export interface Thread { id: string; title: string; agent: string; model?: string; effort?: string; mode: PermissionMode; turns: Turn[] }

export interface PermissionAsk { id: string; thread: string; title: string; detail?: string; options: Array<{ id: string; label: string; allow: boolean }> }

export interface PageContext {
  url: string;
  selector?: string;
  component?: string;
  hierarchy?: string[];
  source?: string;
  /** Where the component is used, as "file:line" */
  callSite?: string;
  /** Compiled locations the page could not map to source */
  sourceFrame?: { url: string; line: number; column: number };
  callSiteFrame?: { url: string; line: number; column: number };
  html?: string;
  styles?: Record<string, string>;
  /** Drafts made by hand on the page */
  changes?: string;
  canvas?: { file: string; nodes: string[] };
}

export interface SendParams {
  thread?: string;
  agent: string;
  model?: string;
  effort?: string;
  mode: PermissionMode;
  prompt: string;
  context?: PageContext;
  images?: Array<{ mime: string; base64: string }>;
}

export interface VariantInfo { id: string; label: string; agent: string; status: "queued" | "working" | "ready" | "failed" | "applied"; url?: string; error?: string; workspace?: string; files: TurnFile[] }
export interface VariantSet { id: string; mode: "servers" | "one-at-a-time"; route: string; selector?: string; prompt: string; /** Why this differs from what was asked */ note?: string; variants: VariantInfo[] }

export type Applied = { ok: true; files: string[] } | { ok: false; conflicts: string[] };

export interface Methods {
  "project.info": { params: {}; result: ProjectInfo };
  /** Pages found in route files and the sitemap */
  /** Stop this companion */
  "project.close": { params: {}; result: {} };
  "project.routes": { params: {}; result: string[] };
  "agents.list": { params: { refresh?: boolean }; result: AgentInfo[] };
  "agents.setup": { params: { id: string; action: "install" | "login" | "update" }; result: { ok: boolean; output: string } };
  "agents.cancelSetup": { params: { id: string }; result: {} };
  "agents.add": { params: { kind: string; label: string } | { command: string; args: string[]; label: string }; result: AgentInfo[] };
  "agents.remove": { params: { id: string }; result: AgentInfo[] };
  "chat.send": { params: SendParams; result: { thread: string; turn: string } };
  "chat.cancel": { params: { thread: string }; result: {} };
  "chat.permission": { params: { id: string; option: string }; result: {} };
  "chat.threads": { params: {}; result: Thread[] };
  "chat.undo": { params: { thread: string; turn: string; paths?: string[] }; result: Applied };
  "workspace.start": { params: { mode: "worktree" | "inplace"; copyEnv?: boolean; setupCommand?: string; devCommand?: string; /** The exact commands the user was shown, or `true` for whatever is current */ consent?: boolean | { devCommand?: string | null; setupCommand?: string | null }; url?: string }; result: ProjectInfo };
  "workspace.diff": { params: {}; result: { files: TurnFile[]; patch: string } };
  "workspace.keep": { params: {}; result: Applied };
  "workspace.discard": { params: {}; result: ProjectInfo };
  "server.restart": { params: { workspace: string }; result: ProjectInfo };
  "server.logs": { params: { workspace: string }; result: { logs: string } };
  /** A canvas tool, called by an agent we did not start */
  "canvas.tool": { params: { name: string; args: unknown }; result: { text: string } };
  "canvas.get": { params: { file: string }; result: { file: string; doc: CanvasDoc; error?: string } };
  "canvas.apply": { params: { file: string; ops: CanvasOp[] }; result: { doc: CanvasDoc; inverse: CanvasOp[] } };
  "canvas.saveImage": { params: { dataUrl: string }; result: { src: string } };
  "canvas.readImage": { params: { src: string }; result: { dataUrl: string } };
  "variants.create": { params: { prompt: string; route: string; context?: PageContext; mode: "servers" | "one-at-a-time"; runs: Array<{ agent: string; model?: string; effort?: string }>; permission: PermissionMode; canvas?: string; /** Sent to every agent */ images?: SendParams["images"] }; result: VariantSet };
  "variants.list": { params: {}; result: VariantSet[] };
  "variants.captured": { params: { set: string; variant: string }; result: {} };
  /** `from`: another variant whose code changes the agent should borrow from */
  "variants.tweak": { params: { set: string; variant: string; prompt: string; from?: string }; result: {} };
  "variants.show": { params: { set: string; variant: string | null }; result: Applied };
  "variants.use": { params: { set: string; variant: string }; result: Applied };
  "variants.discard": { params: { set: string }; result: {} };
  "comments.list": { params: { repo?: string }; result: { events: CommentEvent[]; author: string } };
  "comments.add": { params: { events: CommentEvent[]; repo?: string }; result: {} };
  "comments.check": { params: { repo?: string }; result: { ok: boolean; message?: string } };
  "comments.canvas": { params: { repo: string; file: string }; result: { doc: CanvasDoc } };
}

export type Method = keyof Methods;

export type CompanionEvent =
  | { event: "project"; data: ProjectInfo }
  | { event: "thread"; data: Thread }
  | { event: "text"; data: { thread: string; turn: string; text: string } }
  | { event: "permission"; data: PermissionAsk }
  | { event: "permission-done"; data: { id: string } }
  /** An agent finished changing code in a workspace: recapture its pages */
  | { event: "code-changed"; data: { workspace: string; url?: string; needsReload: boolean; sensitive: string[] } }
  /** Something outside us edited the checkout: Before is out of date */
  | { event: "checkout-changed"; data: {} }
  | { event: "canvas"; data: { file: string; doc: CanvasDoc; error?: string; by: string } }
  | { event: "variants"; data: VariantSet[] }
  | { event: "variant-capture"; data: { set: string; variant: string; url: string } }
  | { event: "setup-output"; data: { id: string; text: string } };
