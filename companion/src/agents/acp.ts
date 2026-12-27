/** Agent Client Protocol: one connection for Cursor, Grok Build, Antigravity and custom agents. */
import { readFile, writeFile, mkdir, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { run, WINDOWS } from "../exec.js";
import { JsonRpc } from "./jsonrpc.js";
import { isSensitive, type AgentDriver, type AgentSession, type ModelInfo, type PermissionMode, type StartArgs } from "./types.js";

const clientInfo = { name: "chromo", title: "Page Designer", version: "0.4.2" };
const EDITS = new Set(["edit", "delete", "move"]);
const ps = (script: string) => ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script];
/** Stays in the project and touches nothing that runs code. On Windows, another drive gives a full path. */
export const safeEdit = (rel: string[], windows = WINDOWS) =>
  rel.length > 0 && rel.every((f) => !f.startsWith("..") && !(windows ? path.win32 : path).isAbsolute(f) && !isSensitive(f, windows));

class AcpSession implements AgentSession {
  rpc!: JsonRpc;
  private id?: string;
  private caps: any = {};
  private asks = new Map<string, (r: any) => void>();
  private titles = new Map<string, { title: string; kind: string }>();
  private seq = 0;
  private replaying = false;
  private cancelled = false;
  options: any[] = [];
  constructor(private name: string, private a: StartArgs, private modeIds?: Partial<Record<PermissionMode, string>>, private meta?: AcpSpec["meta"]) {}

  async open(bin: string, args: string[]) {
    const a = this.a;
    this.rpc = new JsonRpc(this.name, bin, args, a.cwd, a.env, (m, p) => m === "session/update" && this.update(p.update), (m, p) => this.request(m, p));
    const init = await this.rpc.request("initialize", { protocolVersion: 1, clientInfo, clientCapabilities: { fs: { readTextFile: true, writeTextFile: true }, terminal: false } }, 30_000);
    this.caps = init.agentCapabilities ?? {};
    const mcpServers = a.mcp && this.caps.mcpCapabilities?.http
      ? [{ type: "http", name: "chromo", url: a.mcp.url, headers: [{ name: "Authorization", value: `Bearer ${a.mcp.token}` }] }] : [];
    const _meta = this.meta?.(a.mode);
    let r: any;
    if (a.resume && this.caps.sessionCapabilities?.resume) {
      r = await this.rpc.request("session/resume", { sessionId: a.resume, cwd: a.cwd, mcpServers, _meta }, 60_000);
      this.id = a.resume;
    } else if (a.resume && this.caps.loadSession) {
      this.replaying = true;
      r = await this.rpc.request("session/load", { sessionId: a.resume, cwd: a.cwd, mcpServers, _meta }, 60_000);
      this.replaying = false;
      this.id = a.resume;
    } else {
      r = await this.rpc.request("session/new", { cwd: a.cwd, mcpServers, _meta }, 60_000);
      this.id = r.sessionId;
    }
    this.options = r?.configOptions ?? [];
    await this.set("model", a.model);
    await this.set("thought_level", a.effort);
    const mode = this.modeIds?.[a.mode];
    if (mode && r?.modes?.availableModes?.some((m: any) => m.id === mode)) {
      await this.rpc.request("session/set_mode", { sessionId: this.id, modeId: mode }, 15_000);
    }
  }

  private async set(category: string, value?: string) {
    const o = value && this.options.find((x) => x.category === category || x.id === category);
    if (!o) return;
    const r = await this.rpc.request("session/set_config_option", { sessionId: this.id, configId: o.id, value }, 15_000);
    this.options = r?.configOptions ?? this.options;
  }
  sessionId() { return this.id; }

  private update(u: any) {
    if (this.replaying || !u) return;
    if (u.sessionUpdate === "agent_message_chunk" && u.content?.type === "text") this.a.emit({ type: "text", text: u.content.text });
    if (u.sessionUpdate === "tool_call" || u.sessionUpdate === "tool_call_update") {
      const known = this.titles.get(u.toolCallId);
      const t = { title: u.title ?? known?.title ?? "Working", kind: u.kind ?? known?.kind ?? "other" };
      this.titles.set(u.toolCallId, t);
      this.a.emit({ type: "tool", id: u.toolCallId, ...t, status: u.status === "completed" ? "done" : u.status === "failed" ? "failed" : "running" });
    }
    if (u.sessionUpdate === "config_option_update") this.options = u.configOptions ?? this.options;
  }

  /** Keep file requests inside the workspace, following symlinks. */
  private async inside(p: string): Promise<string> {
    const root = await realpath(this.a.cwd);
    const abs = path.resolve(this.a.cwd, p);
    let probe = abs;
    for (;;) {
      const real = await realpath(probe).catch(() => null);
      if (real) {
        const full = path.join(real, path.relative(probe, abs));
        if (full !== root && !full.startsWith(root + path.sep)) throw new Error("That file is outside the project.");
        return abs;
      }
      const up = path.dirname(probe);
      if (up === probe) throw new Error("That file is outside the project.");
      probe = up;
    }
  }

  private async request(method: string, p: any): Promise<any> {
    if (method === "session/request_permission") return this.permission(p);
    if (method === "fs/read_text_file") {
      const text = await readFile(await this.inside(p.path), "utf8");
      if (!p.line && !p.limit) return { content: text };
      const lines = text.split("\n"), from = (p.line ?? 1) - 1;
      return { content: lines.slice(from, p.limit ? from + p.limit : undefined).join("\n") };
    }
    if (method === "fs/write_text_file") {
      const file = await this.inside(p.path);
      const rel = path.relative(this.a.cwd, file);
      if (this.a.mode === "supervised" || (this.a.mode !== "full" && isSensitive(rel))) {
        const ok = await this.confirm(`Edit ${rel}`, rel);
        if (!ok) throw new Error("The user did not allow this edit.");
      }
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, p.content);
      return {};
    }
    throw Object.assign(new Error(`${method} is not supported`), { code: -32601 });
  }

  private async confirm(title: string, detail: string): Promise<boolean> {
    const r = await this.askUser(title, detail, [{ optionId: "yes", name: "Allow", kind: "allow_once" }, { optionId: "no", name: "Don't allow", kind: "reject_once" }]);
    return r.outcome.optionId === "yes";
  }

  private askUser(title: string, detail: string | undefined, options: any[]): Promise<any> {
    return new Promise((resolve) => {
      const id = `acp-${++this.seq}`;
      this.asks.set(id, resolve);
      this.a.emit({ type: "permission", id, title, detail, options: options.map((o) => ({ id: o.optionId, label: o.name, allow: String(o.kind).startsWith("allow") })) });
    });
  }

  private permission(p: any): Promise<any> {
    if (this.cancelled) return Promise.resolve({ outcome: { outcome: "cancelled" } });
    const known = this.titles.get(p.toolCall?.toolCallId);
    const kind = p.toolCall?.kind ?? known?.kind ?? "other";
    const files: string[] = (p.toolCall?.locations ?? []).map((l: any) => String(l.path));
    for (const c of p.toolCall?.content ?? []) if (c.type === "diff" && c.path) files.push(c.path);
    const rel = files.map((f) => path.relative(this.a.cwd, path.resolve(this.a.cwd, f)));
    // An edit is only pre-approved when we can see it stays in the project and
    // touches nothing that runs code.
    const auto = this.a.mode === "full" || (this.a.mode !== "supervised" && EDITS.has(kind) && safeEdit(rel));
    const allow = p.options.find((o: any) => o.kind === "allow_once") ?? p.options.find((o: any) => o.kind === "allow_always");
    if (auto && allow) return Promise.resolve({ outcome: { outcome: "selected", optionId: allow.optionId } });
    return this.askUser(p.toolCall?.title ?? known?.title ?? "Use a tool", rel.join(", ") || undefined, p.options);
  }

  async prompt(text: string, images: Array<{ mime: string; base64: string }> = []) {
    this.cancelled = false;
    const blocks: any[] = [{ type: "text", text }];
    if (this.caps.promptCapabilities?.image) blocks.push(...images.map((i) => ({ type: "image", mimeType: i.mime, data: i.base64 })));
    const r = await this.rpc.request("session/prompt", { sessionId: this.id, prompt: blocks });
    if (r.stopReason === "refusal") throw new Error(`${this.name} declined this request.`);
    return { stop: r.stopReason === "cancelled" ? "cancelled" as const : "done" as const };
  }
  respond(id: string, optionId: string) { this.asks.get(id)?.({ outcome: { outcome: "selected", optionId } }); this.asks.delete(id); }
  cancel() {
    this.cancelled = true;
    this.rpc.notify("session/cancel", { sessionId: this.id });
    for (const f of this.asks.values()) f({ outcome: { outcome: "cancelled" } });
    this.asks.clear();
  }
  close() { this.rpc.proc.close(); }
}

interface AcpSpec {
  kind: string; name: string; command: string; args: string[] | ((mode: PermissionMode) => string[]);
  minVersion: string; modes: PermissionMode[]; modeIds?: Partial<Record<PermissionMode, string>>;
  install: AgentDriver["install"]; login: string[]; update?: string[]; accountEnv?: string;
  fallback?: string; meta?: (mode: PermissionMode) => Record<string, unknown>;
  verify?: AgentDriver["verify"]; signedIn?: AgentDriver["signedIn"];
}

export function acpDriver(s: AcpSpec): AgentDriver {
  const args = (m: PermissionMode) => (typeof s.args === "function" ? s.args(m) : s.args);
  const open = async (bin: string, a: StartArgs) => {
    const session = new AcpSession(s.name, a, s.modeIds, s.meta);
    try { await session.open(bin, args(a.mode)); return session; } catch (e) { session.rpc?.proc.close(); throw e; }
  };
  return {
    ...s,
    // With no status command, opening a session is the only way to find out.
    signedIn: s.signedIn ?? (async (bin, env) => {
      try { (await open(bin, { cwd: tmpdir(), mode: "supervised", env, emit: () => {} })).close(); return true; }
      catch (e) { return /auth|sign.?in|log.?in|credential/i.test((e as Error).message) ? false : null; }
    }),
    async models(bin, env): Promise<ModelInfo[]> {
      const session = await open(bin, { cwd: tmpdir(), mode: "supervised", env, emit: () => {} });
      try {
        const flat = (o: any) => (o?.options ?? []).flatMap((x: any) => x.options ?? [x]);
        const efforts = flat(session.options.find((o) => o.category === "thought_level")).map((e: any) => e.value);
        return flat(session.options.find((o) => o.category === "model" || o.id === "model")).map((m: any) => ({ id: m.value, name: m.name, efforts: efforts.length ? efforts : undefined }));
      } finally { session.close(); }
    },
    start: open,
  };
}

export const cursor = acpDriver({
  kind: "cursor", name: "Cursor", command: "cursor-agent", fallback: "agent", args: ["acp"], minVersion: "0",
  // Cursor's own settings decide what it asks about, so only offer one mode.
  modes: ["acceptEdits"],
  install: { mac: ["/bin/sh", "-c", "curl https://cursor.com/install -fsS | bash"], linux: ["/bin/sh", "-c", "curl https://cursor.com/install -fsS | bash"], windows: ps("irm 'https://cursor.com/install?win32=true' | iex"), docs: "https://docs.cursor.com/en/cli/installation" },
  login: ["login"], update: ["update"],
  // Grok also installs a command called `agent`; only trust one that says Cursor.
  verify: async (bin) => /cursor/i.test((await run(bin, ["--help"], { timeout: 8000, ok: [1] }).catch(() => ({ stdout: "", stderr: "" }))).stdout),
  signedIn: async (bin, env) => { const r = await run(bin, ["status"], { env, timeout: 15_000, ok: [1] }).catch(() => null); return r ? /logged in/i.test(r.stdout) && !/not logged in/i.test(r.stdout) : null; },
});

export const grok = acpDriver({
  kind: "grok", name: "Grok Build", command: "grok",
  // The mode is fixed when the process starts; changing it resumes the session.
  args: ["agent", "stdio"], minVersion: "0",
  meta: (m) => ({ yoloMode: m === "full", autoMode: m === "auto" }),
  modes: ["supervised", "acceptEdits", "auto", "full"],
  install: { mac: ["/bin/sh", "-c", "curl -fsSL https://x.ai/cli/install.sh | bash"], linux: ["/bin/sh", "-c", "curl -fsSL https://x.ai/cli/install.sh | bash"], windows: ps("irm https://x.ai/cli/install.ps1 | iex"), docs: "https://docs.x.ai/build/overview" },
  login: ["login"],
});

export const antigravity = acpDriver({
  kind: "antigravity", name: "Antigravity", command: "agy", args: ["acp", "--process-per-session"], minVersion: "1.5.0",
  // Its own tools edit workspace files without asking, even in its "Ask before
  // edits" mode (seen in 1.6.4), so "Ask first" is not a promise we can make.
  modes: ["acceptEdits", "full"],
  install: { mac: ["/bin/sh", "-c", "curl -fsSL https://antigravity.google/cli/install.sh | bash"], linux: ["/bin/sh", "-c", "curl -fsSL https://antigravity.google/cli/install.sh | bash"], windows: ps("irm https://antigravity.google/cli/install.ps1 | iex"), docs: "https://antigravity.google/docs/cli" },
  login: ["acp", "--login"], update: ["update"],
});
