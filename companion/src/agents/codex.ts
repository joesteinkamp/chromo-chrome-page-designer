import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { run } from "../exec.js";
import { JsonRpc } from "./jsonrpc.js";
import { isSensitive, type AgentDriver, type AgentSession, type ModelInfo, type PermissionMode, type StartArgs } from "./types.js";

const POLICY: Record<PermissionMode, { approvalPolicy: string; sandbox: string }> = {
  supervised: { approvalPolicy: "untrusted", sandbox: "read-only" },
  acceptEdits: { approvalPolicy: "on-request", sandbox: "workspace-write" },
  auto: { approvalPolicy: "on-request", sandbox: "workspace-write" },
  full: { approvalPolicy: "never", sandbox: "danger-full-access" },
};

const clientInfo = { name: "chromo", title: "Page Designer", version: "0.4.1" };

/** The project is writable, except files that run code. Changing those needs the user's approval. */
async function guarded(cwd: string) {
  const out = await run("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd }).then((r) => r.stdout.split("\0"), () => readdir(cwd));
  const risky = [...new Set(out)].filter((f) => f && !f.startsWith("..") && isSensitive(f)).slice(0, 300);
  return { default_permissions: "chromo", permissions: { chromo: { extends: ":workspace", filesystem: { ":workspace_roots": { ".": "write", ...Object.fromEntries(risky.map((f) => [f, "read"])) } } } } };
}

class CodexSession implements AgentSession {
  rpc!: JsonRpc;
  private thread?: string;
  private turnId?: string;
  private turn: { resolve: (v: { stop: "done" | "cancelled" }) => void; reject: (e: Error) => void } | null = null;
  private asks = new Map<string, (decision: string) => void>();
  private seq = 0;
  /** Files each announced edit touches */
  private edits = new Map<string, string[]>();
  private lastError = "";
  constructor(private a: StartArgs) {}

  async open(bin: string) {
    const a = this.a;
    const args = ["app-server"];
    if (a.mcp) args.push("-c", `mcp_servers.chromo.url=${JSON.stringify(a.mcp.url)}`, "-c", 'mcp_servers.chromo.bearer_token_env_var="CHROMO_MCP_TOKEN"');
    this.rpc = new JsonRpc("Codex", bin, args, a.cwd, { ...a.env, ...(a.mcp ? { CHROMO_MCP_TOKEN: a.mcp.token } : {}) }, (m, p) => this.on(m, p), (m, p) => this.ask(m, p));
    this.rpc.proc.onClose((e) => { this.turn?.reject(e); this.turn = null; });
    await this.rpc.request("initialize", { clientInfo, capabilities: null }, 20_000);
    this.rpc.notify("initialized");
    const { approvalPolicy, sandbox } = POLICY[a.mode];
    const open = (limits: object) => {
      // The user's own Codex may let a reviewer agent approve. Here the person decides.
      const base = { cwd: a.cwd, model: a.model ?? null, approvalPolicy, approvalsReviewer: "user", ...limits };
      return a.resume ? this.rpc.request("thread/resume", { threadId: a.resume, ...base, excludeTurns: true }, 60_000) : this.rpc.request("thread/start", base, 60_000);
    };
    let r = a.mode === "acceptEdits" ? await open({ config: await guarded(a.cwd) }).catch(() => null) : null;
    // Older versions have no such profiles. Risky files are still flagged after the turn.
    if (r?.activePermissionProfile?.id !== "chromo") r = await open({ sandbox });
    this.thread = r.thread.id;
  }
  sessionId() { return this.thread; }

  private on(method: string, p: any) {
    if (p?.threadId && p.threadId !== this.thread) return;
    const { emit } = this.a;
    switch (method) {
      case "item/agentMessage/delta": emit({ type: "text", text: p.delta }); break;
      case "item/started": case "item/completed": {
        const i = p.item, end = method === "item/completed";
        if (i.type === "agentMessage" && end) emit({ type: "text", text: "\n\n" });
        const status = !end ? "running" as const : i.status === "failed" || i.status === "declined" ? "failed" as const : "done" as const;
        if (i.type === "commandExecution") emit({ type: "tool", id: i.id, title: `Run ${String(i.command).slice(0, 120)}`, kind: "execute", status });
        if (i.type === "fileChange") this.edits.set(i.id, (i.changes ?? []).flatMap((c: any) => [c.path, c.kind?.move_path].filter(Boolean)));
        if (i.type === "fileChange") emit({ type: "tool", id: i.id, title: `Edit ${i.changes?.map((c: any) => path.relative(this.a.cwd, c.path)).join(", ") || "files"}`, kind: "edit", status });
        if (i.type === "mcpToolCall") emit({ type: "tool", id: i.id, title: String(i.tool).replace(/_/g, " "), kind: "mcp", status });
        break;
      }
      case "turn/started": this.turnId = p.turn.id; break;
      case "error": this.lastError = p.error?.message ?? ""; if (p.willRetry) emit({ type: "note", text: "Reconnecting to Codex…" }); break;
      case "turn/completed": {
        const t = this.turn; this.turn = null;
        if (p.turn.status === "failed") t?.reject(new Error(p.turn.error?.message || this.lastError || "Codex could not finish."));
        else t?.resolve({ stop: p.turn.status === "interrupted" ? "cancelled" : "done" });
      }
    }
  }

  private ask(method: string, p: any): Promise<any> {
    const ask = (title: string, detail: string | undefined, session = true) => new Promise<{ decision: string }>((resolve) => {
      const id = `codex-${++this.seq}`;
      this.asks.set(id, (decision) => resolve({ decision }));
      this.a.emit({ type: "permission", id, title, detail, options: [{ id: "accept", label: "Allow", allow: true }, ...(session ? [{ id: "acceptForSession", label: "Allow for this session", allow: true }] : []), { id: "decline", label: "Don't allow", allow: false }] });
    });
    if (method === "item/commandExecution/requestApproval") return ask(`Run ${p.command ?? "a command"}`, p.reason ?? p.command);
    if (method === "item/fileChange/requestApproval") {
      const files = (this.edits.get(p.itemId) ?? []).map((f) => path.relative(this.a.cwd, path.resolve(this.a.cwd, f)));
      const safe = files.length > 0 && files.every((f) => !f.startsWith("..") && !path.isAbsolute(f) && !isSensitive(f));
      if (this.a.mode === "acceptEdits" && safe && !p.grantRoot) return Promise.resolve({ decision: "accept" });
      // "For this session" would also cover later edits to files that must always ask.
      return ask(`Edit ${files.join(", ") || "files"}`, p.reason ?? undefined, this.a.mode === "supervised");
    }
    if (method === "mcpServer/elicitation/request") {
      // Codex asks before using a tool server. Ours only edits the canvas.
      if (p.serverName === "chromo") return Promise.resolve({ action: "accept", content: {}, _meta: null });
      return Promise.resolve({ action: "decline", content: null, _meta: null });
    }
    return Promise.reject(Object.assign(new Error("Not supported"), { code: -32601 }));
  }

  async prompt(text: string, images: Array<{ mime: string; base64: string }> = []) {
    const dir = images.length ? await mkdtemp(path.join(tmpdir(), "chromo-img-")) : null;
    try {
      const files = await Promise.all(images.map(async (im, i) => { const f = path.join(dir!, `${i}.${im.mime.split("/")[1]}`); await writeFile(f, Buffer.from(im.base64, "base64")); return f; }));
      const done = new Promise<{ stop: "done" | "cancelled" }>((resolve, reject) => { this.turn = { resolve, reject }; });
      done.catch(() => {});
      await this.rpc.request("turn/start", {
        threadId: this.thread, effort: this.a.effort ?? null,
        input: [{ type: "text", text, text_elements: [] }, ...files.map((p) => ({ type: "localImage", path: p }))],
      }, 60_000);
      return await done;
    } finally { if (dir) await rm(dir, { recursive: true, force: true }); }
  }
  respond(id: string, option: string) { this.asks.get(id)?.(option); this.asks.delete(id); }
  cancel() {
    for (const f of this.asks.values()) f("cancel");
    this.asks.clear();
    if (this.turnId) this.rpc.request("turn/interrupt", { threadId: this.thread, turnId: this.turnId }).catch(() => {});
  }
  close() { this.rpc.proc.close(); }
}

export const codex: AgentDriver = {
  kind: "codex", name: "Codex", command: "codex", minVersion: "0.100.0",
  // Codex has one workspace-write sandbox, so there is no separate "auto".
  modes: ["supervised", "acceptEdits", "full"],
  install: { mac: ["npm", "install", "-g", "@openai/codex"], linux: ["npm", "install", "-g", "@openai/codex"], windows: ["npm", "install", "-g", "@openai/codex"], docs: "https://developers.openai.com/codex/cli" },
  login: ["login"], accountEnv: "CODEX_HOME",
  async signedIn(bin, env) {
    if (env?.OPENAI_API_KEY) return true;
    const r = await run(bin, ["login", "status"], { env, timeout: 15_000, ok: [1] }).catch(() => null);
    return r ? r.code === 0 && !/not logged in/i.test(r.stdout + r.stderr) : null;
  },
  async models(bin, env): Promise<ModelInfo[]> {
    const rpc = new JsonRpc("Codex", bin, ["app-server"], tmpdir(), env, () => {}, async () => { throw new Error("Not supported"); });
    try {
      await rpc.request("initialize", { clientInfo, capabilities: null }, 15_000);
      rpc.notify("initialized");
      const r = await rpc.request("model/list", {}, 15_000);
      return r.data.filter((m: any) => !m.hidden).map((m: any) => ({ id: m.model, name: m.displayName, efforts: m.supportedReasoningEfforts?.map((e: any) => e.reasoningEffort) }));
    } finally { rpc.proc.close(); }
  },
  async start(bin, a) { const s = new CodexSession(a); try { await s.open(bin); return s; } catch (e) { s.rpc?.proc.close(); throw e; } },
};
