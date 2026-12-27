import { randomUUID } from "node:crypto";
import { run } from "../exec.js";
import { LineProcess } from "./jsonrpc.js";
import type { AgentDriver, AgentSession, PermissionMode, StartArgs } from "./types.js";

const MODE: Record<PermissionMode, string> = { supervised: "default", acceptEdits: "acceptEdits", auto: "auto", full: "bypassPermissions" };

/** Ask rules win over acceptEdits, so these are confirmed in every mode but full. */
const ASK = ["package.json", ".npmrc", "*.config.js", "*.config.ts", "*.config.mjs", "*.config.cjs", "*.config.mts", ".husky/**", ".githooks/**", ".env*", "Makefile", "Dockerfile", "docker-compose*", "compose*.yaml", "compose*.yml", "chromo.config.json"]
  .flatMap((p) => [`Edit(**/${p})`, `Edit(${p})`]);

class ClaudeSession implements AgentSession {
  private proc: LineProcess;
  private id?: string;
  private turn: { resolve: (v: { stop: "done" | "cancelled" }) => void; reject: (e: Error) => void } | null = null;
  private asks = new Map<string, any>();
  private tools = new Map<string, string>();
  private cancelled = false;
  private streamed = false;

  constructor(bin: string, private a: StartArgs) {
    this.id = a.resume;
    const args = [
      "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
      "--permission-mode", MODE[a.mode], "--permission-prompt-tool", "stdio",
      "--settings", JSON.stringify({ permissions: { ask: a.mode === "full" ? [] : ASK } }),
    ];
    if (a.model) args.push("--model", a.model);
    if (a.effort) args.push("--effort", a.effort);
    if (a.resume) args.push("--resume", a.resume);
    // Passed through the environment so the token never shows in process lists.
    if (a.mcp) args.push("--mcp-config", JSON.stringify({ mcpServers: { chromo: { type: "http", url: a.mcp.url, headers: { Authorization: "Bearer ${CHROMO_MCP_TOKEN}" } } } }), "--allowedTools", "mcp__chromo");
    this.proc = new LineProcess("Claude Code", bin, args, a.cwd, { ...a.env, CHROMO_MCP_TOKEN: a.mcp?.token, CLAUDECODE: undefined, CLAUDE_CODE_ENTRYPOINT: undefined }, (m) => this.on(m));
    this.proc.onClose((e) => { this.turn?.reject(e); this.turn = null; });
  }

  sessionId() { return this.id; }

  private on(m: any) {
    if (m.session_id) this.id = m.session_id;
    if (m.type === "stream_event") {
      const d = m.event?.delta;
      if (d?.type === "text_delta" && !m.parent_tool_use_id) { this.streamed = true; this.a.emit({ type: "text", text: d.text }); }
      if (m.event?.type === "message_start") this.streamed = false;
    } else if (m.type === "assistant") {
      for (const c of m.message?.content ?? []) {
        if (c.type === "text" && !this.streamed && !m.parent_tool_use_id) this.a.emit({ type: "text", text: c.text });
        if (c.type === "tool_use") {
          const title = describe(c.name, c.input);
          this.tools.set(c.id, title);
          this.a.emit({ type: "tool", id: c.id, title, kind: c.name, status: "running" });
        }
      }
      if (m.message?.content?.some((c: any) => c.type === "text")) this.a.emit({ type: "text", text: "\n\n" });
    } else if (m.type === "user") {
      for (const c of Array.isArray(m.message?.content) ? m.message.content : []) {
        if (c.type === "tool_result" && this.tools.has(c.tool_use_id)) {
          this.a.emit({ type: "tool", id: c.tool_use_id, title: this.tools.get(c.tool_use_id)!, kind: "", status: c.is_error ? "failed" : "done" });
        }
      }
    } else if (m.type === "control_request" && m.request?.subtype === "can_use_tool") {
      const { tool_name, input, permission_suggestions } = m.request;
      this.asks.set(m.request_id, { input, suggestions: permission_suggestions });
      this.a.emit({
        type: "permission", id: m.request_id, title: describe(tool_name, input), detail: input?.command ?? input?.file_path,
        options: [{ id: "allow", label: "Allow", allow: true }, ...(permission_suggestions?.length ? [{ id: "always", label: "Allow for this session", allow: true }] : []), { id: "deny", label: "Don't allow", allow: false }],
      });
    } else if (m.type === "control_request") {
      this.proc.send({ type: "control_response", response: { subtype: "error", request_id: m.request_id, error: "Not supported" } });
    } else if (m.type === "result") {
      const t = this.turn;
      this.turn = null;
      if (this.cancelled) t?.resolve({ stop: "cancelled" });
      else if (m.is_error) t?.reject(new Error(m.result || (m.errors ?? []).join("\n") || `Claude Code stopped: ${m.subtype}`));
      else t?.resolve({ stop: "done" });
    }
  }

  prompt(text: string, images: Array<{ mime: string; base64: string }> = []) {
    this.cancelled = false;
    return new Promise<{ stop: "done" | "cancelled" }>((resolve, reject) => {
      if (!this.proc.alive) return reject(new Error("Claude Code has stopped."));
      this.turn = { resolve, reject };
      this.proc.send({
        type: "user", session_id: this.id ?? "", parent_tool_use_id: null,
        message: { role: "user", content: [{ type: "text", text }, ...images.map((i) => ({ type: "image", source: { type: "base64", media_type: i.mime, data: i.base64 } }))] },
      });
    });
  }

  respond(id: string, option: string) {
    const ask = this.asks.get(id);
    if (!ask) return;
    this.asks.delete(id);
    const response = option === "deny"
      ? { behavior: "deny", message: "The user did not allow this." }
      : { behavior: "allow", updatedInput: ask.input, ...(option === "always" ? { updatedPermissions: ask.suggestions.map((s: any) => ({ ...s, destination: "session" })) } : {}) };
    this.proc.send({ type: "control_response", response: { subtype: "success", request_id: id, response } });
  }

  cancel() {
    this.cancelled = true;
    for (const id of [...this.asks.keys()]) this.respond(id, "deny");
    this.proc.send({ type: "control_request", request_id: randomUUID(), request: { subtype: "interrupt" } });
  }
  close() { this.proc.close(); }
}

function describe(name: string, input: any): string {
  const file = input?.file_path ?? input?.path ?? input?.notebook_path;
  if (name === "Bash") return `Run ${input?.description || input?.command || "a command"}`;
  if (file) return `${name === "Read" ? "Read" : name === "Write" ? "Write" : "Edit"} ${String(file).split(/[\\/]/).slice(-2).join("/")}`;
  if (name.startsWith("mcp__chromo__")) return name.slice(13).replace(/_/g, " ");
  return input?.pattern ? `${name} ${input.pattern}` : name;
}

export const claude: AgentDriver = {
  kind: "claude", name: "Claude Code", command: "claude", minVersion: "2.0.0",
  modes: ["supervised", "acceptEdits", "auto", "full"],
  install: { mac: ["/bin/sh", "-c", "curl -fsSL https://claude.ai/install.sh | bash"], linux: ["/bin/sh", "-c", "curl -fsSL https://claude.ai/install.sh | bash"], windows: ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "irm https://claude.ai/install.ps1 | iex"], docs: "https://code.claude.com/docs/en/setup" },
  login: ["auth", "login"], update: ["update"], accountEnv: "CLAUDE_CONFIG_DIR",
  async signedIn(bin, env) {
    if (env?.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY) return true;
    const r = await run(bin, ["auth", "status"], { env, timeout: 15_000, ok: [1] }).catch(() => null);
    try { return Boolean(JSON.parse(r!.stdout).loggedIn); } catch { return null; }
  },
  // The CLI accepts these aliases and picks the current version of each.
  models: async () => ["opus", "sonnet", "haiku"].map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1), efforts: id === "haiku" ? undefined : ["low", "medium", "high"] })),
  start: async (bin, a) => new ClaudeSession(bin, a),
};
