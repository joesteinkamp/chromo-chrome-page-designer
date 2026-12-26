import { randomUUID } from "node:crypto";
import { callCanvas } from "./mcp.js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { readFileSync, watch, type FSWatcher } from "node:fs";
import path from "node:path";
import { Agents, type Agent } from "./agents/registry.js";
import { isSensitive, type AgentSession } from "./agents/types.js";
import { findNode, walkNodes, type CanvasOp } from "./canvas-model.js";
import { CanvasStore } from "./canvas-store.js";
import { CommentStore, checkRepoUrl, explainGitError, gitIdentity, originUrl, sameRepo } from "./comments.js";
import { readProjectConfig, type ProjectConfig } from "./config.js";
import { lowOnMemory } from "./memory.js";
import { projectRoutes } from "./routes.js";
import { buildPrompt, handoff } from "./prompt.js";
import type {
  Applied, CompanionEvent, Method, Methods, PageContext, ProjectInfo, SendParams, Thread, Turn, TurnFile, VariantInfo, VariantSet,
} from "./protocol.js";
import { DevServer, detectCommand, findRunning, hasHotReload, STATIC, type DevCommand } from "./servers.js";
import { isBadSourceHint, resolveLocalFrame, type Frame } from "./sourcemap.js";
import { applyPatch, type FileChange } from "./snapshots.js";
import { Workspaces, type Workspace } from "./workspaces.js";

interface Live { session: AgentSession; key: string; cwd: string }
interface RunArgs { agent: string; model?: string; effort?: string; mode: SendParams["mode"]; workspace: Workspace; text: string; images?: SendParams["images"]; turn: Turn; thread?: Thread }

/** What the user agreed to run. Older files hold just the dev command. */
interface Consent { devCommand?: string | null; setupCommand?: string | null }

const short = () => randomUUID().slice(0, 8);
const MAX_VARIANTS = 3;

export class Companion {
  readonly agents: Agents;
  readonly canvas: CanvasStore;
  mcp?: { url: string; token: string };
  /** Started by the extension, not from a terminal */
  managed = false;
  onClose?: () => void;
  private mode: ProjectInfo["mode"] = "none";
  private active = "checkout";
  private servers = new Map<string, DevServer>();
  /** The command this session runs. Only set once the user has agreed to it. */
  private command: DevCommand | string | null = null;
  /** Typed by the user in place of the project's own, until the config changes */
  private typed?: { command: string; config?: string };
  private threads = new Map<string, Thread>();
  private live = new Map<string, Live>();
  private busy = new Map<string, string>();
  private asks = new Map<string, AgentSession>();
  private sets = new Map<string, VariantSet & { patches: Map<string, string>; bases: Map<string, string>; shown: string | null; target: string }>();
  private captures = new Map<string, () => void>();
  private stores = new Map<string, CommentStore>();
  private watchers: FSWatcher[] = [];
  private selection?: PageContext;
  private closed = false;

  private constructor(readonly project: string, private stateDir: string, private ws: Workspaces, private emit: (e: CompanionEvent) => void, private givenCommand?: string) {
    this.agents = new Agents(stateDir, (id, text) => emit({ event: "setup-output", data: { id, text } }));
    this.canvas = new CanvasStore(project, (s, by) => emit({ event: "canvas", data: { ...s, by } }));
    this.canvas.watch();
  }

  static async open(project: string, stateDir: string, emit: (e: CompanionEvent) => void, command?: string): Promise<Companion> {
    await mkdir(stateDir, { recursive: true, mode: 0o700 });
    return new Companion(project, stateDir, await Workspaces.open(project, stateDir), emit, command);
  }

  // --- Project ---

  private display(c: DevCommand | string | null) { return c === null ? null : typeof c === "string" ? c : c.display; }

  /** What would run if a session started now, read fresh so edits to the config count at once. */
  private async commands(typed?: string): Promise<{ dev: DevCommand | string | null; config: ProjectConfig | null; error?: string }> {
    const { config, error } = await readProjectConfig(this.project);
    const kept = this.typed && this.typed.config === config?.devCommand ? this.typed.command : undefined;
    const dev = typed ?? kept ?? this.givenCommand ?? config?.devCommand ?? (await detectCommand(this.project, this.ws.root));
    return { dev, config, error };
  }

  private async consents(): Promise<Record<string, string | Consent>> {
    return readFile(path.join(this.stateDir, "consent.json"), "utf8").then(JSON.parse, () => ({}));
  }
  private async consented(): Promise<Consent> {
    const c = (await this.consents())[this.project];
    return typeof c === "string" ? { devCommand: c } : c ?? {};
  }
  private async consent(value: Consent) {
    const all = await this.consents();
    all[this.project] = value;
    await writeFile(path.join(this.stateDir, "consent.json"), JSON.stringify(all, null, 2));
  }
  /** Serving a folder runs nothing, and `--command` was typed by the user. */
  private trusted(dev: DevCommand | string | null) { return dev === null || dev === STATIC || (Boolean(this.givenCommand) && dev === this.givenCommand); }

  async info(): Promise<ProjectInfo> {
    const [now, ok] = await Promise.all([this.commands(), this.consented()]);
    const dev = this.display(now.dev), setup = now.config?.setupCommand ?? null;
    const [identity, remote, canvases, envFiles, leftovers] = await Promise.all([
      gitIdentity(this.project).catch(() => null), originUrl(this.project), this.canvas.list(), this.ws.envFiles().catch(() => []), this.ws.leftovers(),
    ]);
    return {
      name: path.basename(this.project), path: this.project, isGit: this.ws.isGit, devCommand: dev,
      setupCommand: setup, configError: now.error,
      needsConsent: (!this.trusted(now.dev) && dev !== ok.devCommand) || (this.ws.isGit && setup !== null && setup !== ok.setupCommand), envFiles, mode: this.mode, active: this.active, canvases,
      remote: remote?.replace(/\/\/[^@/]+@/, "//") ?? null, identity: identity?.name ?? null, leftovers, managed: this.managed,
      workspaces: this.ws.list().map((w) => ({
        id: w.id, kind: w.kind, label: w.label, path: w.root,
        server: this.servers.get(w.id)?.state ?? { status: "stopped", owned: false },
      })),
    };
  }
  private changed() { if (!this.closed) void this.info().then((data) => this.emit({ event: "project", data })); }

  private server(w: Workspace): DevServer {
    let s = this.servers.get(w.id);
    if (!s) { s = new DevServer(w.id, w.cwd, () => this.changed()); this.servers.set(w.id, s); }
    return s;
  }

  private async startWorkspace(p: Methods["workspace.start"]["params"]): Promise<ProjectInfo> {
    if (this.mode !== "none") throw new Error("A session is already open. Keep or discard it first.");
    const typed = p.devCommand?.trim() || undefined;
    const [{ dev: command, config }, ok] = await Promise.all([this.commands(typed), this.consented()]);
    const given = p.url?.trim() ? local(p.url.trim()) : undefined;
    // A site that already runs, edited in place, needs no command at all.
    const runs = given && p.mode === "inplace" ? null : command;
    const dev = this.display(runs);
    // Only Before and After makes a second copy, so only it runs the setup command.
    const setup = p.mode === "worktree" ? (p.setupCommand ?? config?.setupCommand)?.trim() || null : null;
    const shown = typeof p.consent === "object" ? p.consent : null;
    const refused: string[] = [];
    // A list of commands must match what will run: the config may have changed since it was shown.
    if (dev !== null && runs !== STATIC && (shown ? shown.devCommand !== dev : !p.consent && !this.trusted(command) && ok.devCommand !== dev)) refused.push(dev);
    // A bare "yes" may come from an extension that never showed the repository's
    // setup command, so that one has to be agreed to by name.
    const fromConfig = p.setupCommand === undefined && setup !== null && setup !== ok.setupCommand;
    if (setup !== null && (shown ? shown.setupCommand !== setup : fromConfig || (!p.consent && ok.setupCommand !== setup))) refused.push(setup);
    if (refused.length) {
      this.changed(); // show the commands as they are now
      throw new Error(`Confirm that Chromo may run ${refused.map((c) => `"${c}"`).join(" and ")} in this project.`);
    }
    if (p.consent) await this.consent({ devCommand: this.trusted(runs) ? ok.devCommand : dev, setupCommand: setup ?? ok.setupCommand });
    if (typed) this.typed = { command: typed, config: config?.devCommand };
    this.command = runs;
    const before = this.server(this.ws.checkout);
    // The site from an earlier session may still be running. Only our own tells us when it stops.
    const up = before.state.status === "running" && (before.state.owned || (await answers(before.state.url!)));
    if (!up || (given && given !== before.state.url)) {
      if (given && !(await answers(given))) throw new Error(`Nothing answered at ${given}. Start your site, or clear its address to let Page Designer start it.`);
      const url = given ?? (await findRunning(this.project))[0];
      if (given) await before.stop();
      if (url) before.attach(local(url));
      else if (this.command) await before.start(this.command);
      else throw new Error("No start command was found. Enter the address of your running site, or the command that starts it.");
    }
    if (p.mode === "worktree") {
      if (!this.command) throw new Error("Before and After need a command that can start a second server.");
      const after = await this.ws.create(`after-${short()}`, "after", "After", { copyEnv: p.copyEnv, setupCommand: setup ?? undefined }, this.ws.checkout);
      try { await this.server(after).start(this.command); }
      catch (e) {
        this.servers.delete(after.id);
        await this.ws.discard(after.id);
        throw new Error(`A second copy of the site could not start, so Before and After is not available here. In-place mode still works.\n${(e as Error).message}`);
      }
      this.active = after.id;
    } else {
      this.ws.checkout.base = await this.ws.checkout.snapshots.take();
      this.active = "checkout";
    }
    this.mode = p.mode;
    this.watchFiles();
    const info = await this.info();
    this.emit({ event: "project", data: info });
    return info;
  }

  /** Notice edits made outside us, so views refresh. */
  private watchFiles() {
    this.unwatch();
    const roots = this.active === "checkout" ? [this.ws.checkout] : [this.ws.checkout, this.ws.get(this.active)];
    for (const w of roots) {
      let timer: NodeJS.Timeout | null = null;
      try {
        const fw = watch(w.root, { recursive: true }, (_e, name) => {
          if (!name || /(^|\/)(node_modules|\.git|\.next|\.nuxt|\.svelte-kit|\.vite|\.turbo|dist|build|design)(\/|$)/.test(String(name))) return;
          if (this.busy.has(w.id)) return;
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => {
            if (this.closed || this.busy.has(w.id)) return;
            if (w.id === "checkout" && this.active !== "checkout") this.emit({ event: "checkout-changed", data: {} });
            else this.codeChanged(w, []);
          }, 400);
        });
        fw.on("error", () => {}); fw.unref();
        this.watchers.push(fw);
      } catch { /* views still refresh after agent turns */ }
    }
  }
  private unwatch() { for (const w of this.watchers) w.close(); this.watchers = []; }

  private codeChanged(w: Workspace, files: TurnFile[]) {
    let scripts: Record<string, string> = {};
    try { scripts = JSON.parse(readFileSync(path.join(w.cwd, "package.json"), "utf8")).scripts ?? {}; } catch { /* no scripts */ }
    const hot = hasHotReload(this.command, scripts);
    this.emit({ event: "code-changed", data: { workspace: w.id, url: this.servers.get(w.id)?.state.url, needsReload: !hot, sensitive: files.filter((f) => f.sensitive).map((f) => f.path) } });
  }

  private async closeSession(): Promise<void> {
    if ([...this.busy.keys()].some((id) => id === this.active)) throw new Error("Wait for the agent to finish, or stop it first.");
    this.unwatch();
    for (const [id, l] of this.live) { l.session.close(); this.live.delete(id); }
    if (this.active !== "checkout") {
      await this.servers.get(this.active)?.stop();
      this.servers.delete(this.active);
      await this.ws.discard(this.active);
    }
    this.active = "checkout";
    this.mode = "none";
  }

  // --- Running an agent ---

  private lock(w: Workspace, by: string) {
    if (this.busy.has(w.id)) throw new Error("An agent is already working here. Wait for it, or stop it first.");
    this.busy.set(w.id, by);
  }

  /** One agent turn with a snapshot on each side. The caller holds the lock. */
  private async runTurn(r: RunArgs): Promise<{ before: string; after: string; files: TurnFile[] }> {
    const { turn, workspace: w } = r;
    const before = await w.snapshots.take();
    const agent = await this.agents.get(r.agent);
    const key = JSON.stringify([r.agent, r.model, r.effort, r.mode]);
    const hold = r.thread?.id ?? turn.id;
    let current = this.live.get(hold);
    let intro = "";
    if (current && (current.key !== key || current.cwd !== w.cwd)) {
      const sameAgent = JSON.parse(current.key)[0] === r.agent && current.cwd === w.cwd;
      const resume = sameAgent ? current.session.sessionId() : undefined;
      current.session.close();
      current = await this.open(agent, r, w, hold, key, resume).catch(async (e) => { if (!resume) throw e; return this.open(agent, r, w, hold, key); });
      if (!resume || current.session.sessionId() !== resume) intro = handoff(r.thread?.turns.slice(0, -1) ?? []);
    } else if (!current) {
      current = await this.open(agent, r, w, hold, key);
      intro = handoff(r.thread?.turns.slice(0, -1) ?? []);
    }
    this.live.set(hold, current);
    // The turn stays "running" until its files are known, so nobody sees a
    // finished turn with a missing diff.
    let status: Turn["status"];
    try {
      const { stop } = await current.session.prompt(intro + r.text, r.images);
      status = stop === "cancelled" ? "cancelled" : "done";
    } catch (e) {
      status = "failed";
      turn.error = (e as Error).message;
      current.session.close();
      this.live.delete(hold);
    }
    for (const t of turn.tools) if (t.status === "running") t.status = status === "done" ? "done" : "failed";
    const after = await w.snapshots.take();
    turn.files = mark(await w.snapshots.changes(before, after));
    turn.patch = await w.snapshots.patch(before, after);
    this.trees.set(turn.id, { before, after, workspace: w.id });
    turn.status = status;
    return { before, after, files: turn.files };
  }
  private trees = new Map<string, { before: string; after: string; workspace: string }>();
  /** Where each live session's events go. Sessions outlive single turns. */
  private sinks = new Map<string, { turn: Turn; thread?: Thread }>();

  private async open(agent: Agent, r: RunArgs, w: Workspace, hold: string, key: string, resume?: string): Promise<Live> {
    const bin = await this.agents.bin(agent);
    if (!bin) throw new Error(`${agent.name} is not installed.`);
    let session!: AgentSession;
    session = await agent.driver.start(bin, {
      cwd: w.cwd, mode: r.mode, model: r.model, effort: r.effort, resume, env: agent.env, mcp: this.mcp,
      emit: (e) => {
        const sink = this.sinks.get(hold);
        if (!sink) return;
        const { turn, thread } = sink;
        if (e.type === "text") {
          turn.text += e.text;
          if (thread) this.emit({ event: "text", data: { thread: thread.id, turn: turn.id, text: e.text } });
        } else if (e.type === "tool") {
          const known = turn.tools.find((t) => t.id === e.id);
          if (known) { known.status = e.status; if (e.title) known.title = e.title; } else turn.tools.push({ id: e.id, title: e.title, status: e.status });
          if (thread) this.emit({ event: "thread", data: thread });
        } else if (e.type === "permission") {
          const id = `${hold}:${e.id}`;
          this.asks.set(id, session);
          this.emit({ event: "permission", data: { id, thread: hold, title: thread ? e.title : `${turn.agent}: ${e.title}`, detail: e.detail, options: e.options } });
        }
      },
    });
    return { session, key, cwd: w.cwd };
  }

  private async send(p: SendParams): Promise<{ thread: string; turn: string }> {
    if (!p.prompt.trim()) throw new Error("Write what you want changed.");
    if (this.mode === "none") throw new Error("Start a session first.");
    const w = this.ws.get(this.active);
    const agent = await this.agents.get(p.agent);
    this.lock(w, p.thread ?? "new");
    if (p.context) this.selection = p.context;
    let thread = p.thread ? this.threads.get(p.thread) : undefined;
    if (!thread) {
      thread = { id: short(), title: p.prompt.trim().slice(0, 60), agent: p.agent, mode: p.mode, turns: [] };
      this.threads.set(thread.id, thread);
    }
    Object.assign(thread, { agent: p.agent, model: p.model, effort: p.effort, mode: p.mode });
    const turn: Turn = { id: short(), prompt: p.prompt, agent: agent.name, text: "", tools: [], status: "running", files: [], workspace: w.id };
    thread.turns.push(turn);
    this.sinks.set(thread.id, { turn, thread });
    this.emit({ event: "thread", data: thread });
    const t = thread;
    void (async () => {
      try {
        const context = await this.locate(p.context, w.cwd);
        if (context) this.selection = context;
        const text = await this.compose(p.prompt, context);
        await this.runTurn({ ...p, workspace: w, text, turn, thread: t });
      } catch (e) {
        turn.status = "failed"; turn.error = (e as Error).message;
      } finally {
        this.busy.delete(w.id); // before announcing the end, so a reply can start at once
        this.emit({ event: "thread", data: t });
        if (turn.files.length) this.codeChanged(w, turn.files);
      }
    })();
    return { thread: thread.id, turn: turn.id };
  }

  /** Swap the page's compiled locations for places in this workspace's source. */
  private async locate(ctx: PageContext | undefined, cwd: string): Promise<PageContext | undefined> {
    if (!ctx) return ctx;
    const { sourceFrame, callSiteFrame, ...rest } = ctx;
    // A path on this disk is made relative, so a path into the checkout does
    // not send an agent working in the separate copy over to the user's files.
    const roots = [cwd, ...this.ws.list().map((w) => w.cwd)].map((d) => d + path.sep);
    const relative = (hint: string) => { const root = roots.find((d) => hint.startsWith(d)); return root ? hint.slice(root.length) : hint; };
    const place = async (hint: string | undefined, frame: Frame | undefined) => {
      const good = hint && !isBadSourceHint(hint) ? relative(hint) : undefined;
      const found = frame ? await resolveLocalFrame(cwd, frame) : null;
      if (!found) return good;
      return found.line ? `${found.file}:${found.line}` : good ?? found.file;
    };
    const [source, callSite] = await Promise.all([place(rest.source, sourceFrame), place(rest.callSite, callSiteFrame)]);
    return { ...rest, source, callSite: callSite === source ? undefined : callSite };
  }

  private async compose(prompt: string, ctx?: PageContext): Promise<string> {
    if (!ctx?.canvas) return buildPrompt(prompt, ctx);
    const { doc } = await this.canvas.get(ctx.canvas.file);
    const nodes = ctx.canvas.nodes.map((id) => findNode(doc, id)?.node).filter((n) => n !== undefined);
    const notes: string[] = [];
    walkNodes(nodes, (n) => { if (n.type === "note" && n.text) notes.push(n.text); if (n.context) notes.push(`${n.name ?? n.id}: ${n.context}`); });
    const ops: CanvasOp[] = nodes.filter((n) => n.status === "idea" || !n.status).map((n) => ({ op: "update", id: n.id, set: { status: "building" } }));
    if (ops.length) await this.canvas.apply(ctx.canvas.file, ops, "you");
    return buildPrompt(`${prompt}\n\nWhen it is built, call canvas_mark_built with file "${ctx.canvas.file}", node "${ctx.canvas.nodes[0]}" and the route.`, ctx, { json: JSON.stringify(nodes, null, 1).slice(0, 60_000), notes });
  }

  private async undo(p: Methods["chat.undo"]["params"]): Promise<Applied> {
    const thread = this.threads.get(p.thread);
    const turn = thread?.turns.find((t) => t.id === p.turn);
    const trees = this.trees.get(p.turn);
    if (!thread || !turn || !trees) throw new Error("That change can no longer be undone.");
    const w = this.ws.list().find((x) => x.id === trees.workspace);
    if (!w) throw new Error("The workspace for that change was closed.");
    this.lock(w, "undo");
    try {
      const r = await w.snapshots.revert(trees.before, trees.after, p.paths);
      if (r.ok) {
        if (p.paths) turn.files = turn.files.filter((f) => !p.paths!.includes(f.path));
        else turn.status = "undone";
        this.emit({ event: "thread", data: thread });
      }
      return r;
    } finally { this.busy.delete(w.id); this.codeChanged(w, []); }
  }

  // --- Variants ---

  private publicSet(id: string): VariantSet {
    const { patches: _p, bases: _b, shown: _s, target: _t, ...rest } = this.sets.get(id)!;
    return rest;
  }
  private variantsChanged() { this.emit({ event: "variants", data: [...this.sets.keys()].map((id) => this.publicSet(id)) }); }

  private async createVariants(p: Methods["variants.create"]["params"]): Promise<VariantSet> {
    if (this.mode === "none") throw new Error("Start a session first.");
    if (!p.runs.length || p.runs.length > MAX_VARIANTS) throw new Error(`Choose between 1 and ${MAX_VARIANTS} variants.`);
    const target = this.ws.get(this.active);
    if (p.mode === "servers" && (!this.ws.isGit || !this.command)) throw new Error("This project can run only one server. Make the variants one at a time instead.");
    if (this.busy.has(target.id)) throw new Error("An agent is already working here. Wait for it, or stop it first.");
    // Every variant at once needs a server and an agent each.
    const scarce = p.mode === "servers" && p.runs.length > 1 && (await lowOnMemory());
    const mode = scarce ? "one-at-a-time" : p.mode;
    const id = short();
    const agents = await Promise.all(p.runs.map((r) => this.agents.get(r.agent)));
    const variants: VariantInfo[] = p.runs.map((_r, i) => ({ id: `v${i + 1}`, label: `Variant ${String.fromCharCode(65 + i)}`, agent: agents[i].name, status: "queued", files: [] }));
    const set = { id, mode, note: scarce ? "Your computer is low on memory, so these are made one at a time." : undefined, route: p.route, selector: p.context?.selector, prompt: p.prompt, variants, patches: new Map<string, string>(), bases: new Map<string, string>(), shown: null, target: target.id };
    this.sets.set(id, set);
    this.variantsChanged();
    let context = p.context;
    const text = (i: number) => buildPrompt(
      `${p.prompt}\n\nMake one design variant: ${variants[i].label}, number ${i + 1} of ${variants.length}. Others are being made separately, so commit to one clear direction that differs from the current design. Replace the current version. Do not add switches, routes or hidden alternatives.`, context);
    void (async () => {
      context = await this.locate(p.context, target.cwd);
      if (mode === "servers") {
        // Worktrees are created in turn because Git locks the repository, then agents run together.
        const ready: Array<{ i: number; w: Workspace }> = [];
        for (let i = 0; i < variants.length; i++) {
          if (!this.sets.has(id)) return;
          try { ready.push({ i, w: await this.ws.create(`v-${id}-${i + 1}`, "variant", variants[i].label, { copyEnv: await this.hasEnv(target) }, target) }); }
          catch (e) { variants[i].status = "failed"; variants[i].error = (e as Error).message; this.variantsChanged(); }
        }
        await Promise.all(ready.map(async ({ i, w }) => {
          variants[i].workspace = w.id;
          await this.variantTurn(set.id, variants[i], w, p.runs[i], p.permission, text(i), p.images);
          if (variants[i].status !== "working") return;
          await this.startVariantServer(set.id, variants[i], w);
        }));
      } else {
        this.busy.set(target.id, id);
        try {
          for (let i = 0; i < variants.length; i++) {
            if (!this.sets.has(id)) return;
            if (!(await this.oneAtATime(set.id, variants[i], target, p.runs[i], p.permission, text(i), p.images))) break;
          }
        } finally { this.busy.delete(target.id); this.codeChanged(target, []); }
      }
    })();
    return this.publicSet(id);
  }
  private async hasEnv(w: Workspace) { return w.kind !== "checkout" && (await this.ws.envFiles(w)).length > 0; }

  private async variantTurn(setId: string, v: VariantInfo, w: Workspace, r: { agent: string; model?: string; effort?: string }, mode: SendParams["mode"], text: string, images?: SendParams["images"]): Promise<{ before: string; after: string } | null> {
    v.status = "working"; v.error = undefined;
    this.variantsChanged();
    const turn: Turn = { id: `${setId}-${v.id}`, prompt: text, agent: `${v.label} (${v.agent})`, text: "", tools: [], status: "running", files: [], workspace: w.id };
    this.sinks.set(turn.id, { turn });
    try {
      const out = await this.runTurn({ ...r, mode, workspace: w, text, images, turn });
      v.files = out.files;
      if (turn.status !== "done") throw new Error(turn.error ?? "Stopped.");
      if (!out.files.length) throw new Error("The agent did not change any files.");
      const set = this.sets.get(setId);
      if (set?.mode === "servers") {
        const base = set.bases.get(v.id) ?? out.before;
        set.bases.set(v.id, base);
        set.patches.set(v.id, await w.snapshots.patch(base, out.after));
      }
      return out;
    } catch (e) {
      v.status = "failed"; v.error = (e as Error).message;
      this.variantsChanged();
      return null;
    }
  }

  private async startVariantServer(setId: string, v: VariantInfo, w: Workspace) {
    try {
      const url = await this.server(w).start(this.command!);
      if (!this.sets.has(setId)) { await this.server(w).stop(); return; }
      v.status = "ready"; v.url = url + this.sets.get(setId)!.route;
      this.variantsChanged();
      this.emit({ event: "variant-capture", data: { set: setId, variant: v.id, url: v.url } });
    } catch (e) { v.status = "failed"; v.error = (e as Error).message; this.variantsChanged(); }
  }

  /** Make a variant in the shared copy, let the page be captured, then restore. */
  private async oneAtATime(setId: string, v: VariantInfo, w: Workspace, r: { agent: string; model?: string; effort?: string }, mode: SendParams["mode"], text: string, images?: SendParams["images"]): Promise<boolean> {
    const set = this.sets.get(setId)!;
    const clean = await w.snapshots.take();
    const old = set.patches.get(v.id);
    if (old) { const a = await applyPatch(w.root, old); if (!a.ok) { v.status = "failed"; v.error = `You edited the same lines: ${a.conflicts.join(", ")}`; this.variantsChanged(); return false; } }
    const out = await this.variantTurn(setId, v, w, r, mode, text, images);
    if (out) {
      set.patches.set(v.id, await w.snapshots.patch(clean, out.after));
      const url = (this.servers.get(w.id)?.state.url ?? "") + set.route;
      this.codeChanged(w, v.files);
      const captured = new Promise<void>((resolve) => this.captures.set(`${setId}/${v.id}`, resolve));
      this.emit({ event: "variant-capture", data: { set: setId, variant: v.id, url } });
      await Promise.race([captured, new Promise((res) => setTimeout(res, 45_000).unref())]);
      this.captures.delete(`${setId}/${v.id}`);
    }
    const now = out?.after ?? (await w.snapshots.take());
    const back = await w.snapshots.revert(clean, now);
    if (!back.ok) {
      v.status = "failed";
      v.error = `You edited ${back.conflicts.join(", ")} while this variant was open. It was left in place so your edit is safe.`;
      this.variantsChanged();
      return false;
    }
    if (out) { v.status = "ready"; this.variantsChanged(); }
    return true;
  }

  private variant(p: { set: string; variant: string }) {
    const set = this.sets.get(p.set);
    const v = set?.variants.find((x) => x.id === p.variant);
    if (!set || !v) throw new Error("Those variants were closed.");
    return { set, v };
  }

  /** Put a variant on screen so it can be used, or null to put the original back. */
  private async showVariant(p: Methods["variants.show"]["params"]): Promise<Applied> {
    const set = this.sets.get(p.set);
    if (!set) throw new Error("Those variants were closed.");
    if (set.mode === "servers") {
      if (!p.variant) return { ok: true, files: [] };
      const { v } = this.variant({ set: p.set, variant: p.variant });
      const w = this.ws.get(v.workspace!);
      if (this.server(w).state.status !== "running") v.url = (await this.server(w).start(this.command!)) + set.route;
      this.variantsChanged();
      return { ok: true, files: [] };
    }
    const w = this.ws.get(set.target);
    this.lock(w, "variant");
    try {
      if (set.shown) {
        const r = await applyPatch(w.root, await this.patchOf(set.shown, set.patches), true);
        if (!r.ok) return r;
        set.variants.find((x) => x.id === set.shown)!.status = "ready";
        set.shown = null;
      }
      if (p.variant) {
        const r = await applyPatch(w.root, await this.patchOf(p.variant, set.patches));
        if (!r.ok) return r;
        set.shown = p.variant;
        this.variant({ set: p.set, variant: p.variant }).v.status = "applied";
      }
      return { ok: true, files: [] };
    } finally { this.busy.delete(w.id); this.variantsChanged(); this.codeChanged(w, []); }
  }
  private async patchOf(id: string, patches: Map<string, string>) {
    const p = patches.get(id);
    if (p === undefined) throw new Error("That variant is not ready.");
    return p;
  }

  private async useVariant(p: { set: string; variant: string }): Promise<Applied> {
    const { set, v } = this.variant(p);
    if (v.status !== "ready" && v.status !== "applied") throw new Error("That variant is not ready.");
    const w = this.ws.get(set.target);
    if (set.mode === "servers") {
      this.lock(w, "variant");
      try {
        const r = await this.ws.applyTo(this.ws.get(v.workspace!), w);
        if (!r.ok) return r;
      } finally { this.busy.delete(w.id); }
    } else {
      if (set.shown !== p.variant) { const r = await this.showVariant(p); if (!r.ok) return r; }
      set.shown = null; // now part of the workspace, so discarding must not remove it
    }
    await this.discardVariants(p.set);
    this.codeChanged(w, v.files);
    return { ok: true, files: v.files.map((f) => f.path) };
  }

  private async discardVariants(id: string): Promise<void> {
    const set = this.sets.get(id);
    if (!set) return;
    if (set.shown) { const r = await this.showVariant({ set: id, variant: null }); if (!r.ok) throw new Error(`You edited the variant's lines in ${r.conflicts.join(", ")}. Undo those edits first.`); }
    this.sets.delete(id);
    for (const v of set.variants) {
      this.captures.get(`${id}/${v.id}`)?.();
      const hold = `${id}-${v.id}`;
      const l = this.live.get(hold);
      if (l) { l.session.cancel(); l.session.close(); this.live.delete(hold); }
      this.sinks.delete(hold);
      if (v.workspace) {
        await this.servers.get(v.workspace)?.stop();
        this.servers.delete(v.workspace);
        await this.ws.discard(v.workspace).catch(() => {});
      }
    }
    this.variantsChanged();
  }

  private async tweakVariant(p: Methods["variants.tweak"]["params"]) {
    const { set, v } = this.variant(p);
    if (v.status === "working" || v.status === "queued") throw new Error("That variant is still being made.");
    const agent = (await this.agents.all()).find((a) => a.name === v.agent);
    if (!agent) throw new Error("That agent is no longer set up.");
    const other = p.from && p.from !== p.variant ? set.patches.get(p.from) : undefined;
    if (p.from && p.from !== p.variant && !other) throw new Error("The other variant is not ready.");
    const ideas = other ? `\n\nAnother variant of this design made the changes below. They are not in your files. Borrow from them as asked, and keep the rest of your own version.\n\`\`\`diff\n${other.slice(0, 40_000)}\n\`\`\`` : "";
    const run = { agent: agent.id }, text = buildPrompt(p.prompt + ideas, undefined);
    if (set.shown) { const r = await this.showVariant({ set: p.set, variant: null }); if (!r.ok) throw new Error("You edited the variant on screen. Undo that first."); }
    if (set.mode === "servers") {
      const w = this.ws.get(v.workspace!);
      void this.variantTurn(set.id, v, w, run, "acceptEdits", text).then(async () => {
        if (v.status === "working") await this.startVariantServer(set.id, v, w);
      });
    } else {
      const w = this.ws.get(set.target);
      this.lock(w, set.id);
      void this.oneAtATime(set.id, v, w, run, "acceptEdits", text).finally(() => { this.busy.delete(w.id); this.codeChanged(w, []); });
    }
  }

  // --- Comments ---

  private async store(repo?: string): Promise<CommentStore> {
    const own = await originUrl(this.project);
    // A site's pointer is untrusted. If it names this project's own repo, use
    // the address the user already set up, which carries their sign-in.
    const remote = repo ? (own && sameRepo(checkRepoUrl(repo), own) ? own : checkRepoUrl(repo)) : own;
    if (!remote) throw new Error("This project has no Git remote named origin, so comments cannot be shared. Export a comment file instead.");
    const id = await gitIdentity(this.project);
    if (!id) throw new Error('Git does not know your name yet. Run: git config --global user.name "Your Name" and git config --global user.email you@example.com');
    let s = this.stores.get(remote);
    if (!s) this.stores.set(remote, (s = new CommentStore(remote, this.stateDir, id)));
    return s;
  }
  private async git<T>(f: () => Promise<T>): Promise<T> { try { return await f(); } catch (e) { throw new Error(explainGitError(e)); } }

  // --- Dispatch ---

  private handlers: { [M in Method]: (p: Methods[M]["params"]) => Promise<Methods[M]["result"]> | Methods[M]["result"] } = {
    "project.info": () => this.info(),
    "project.close": async () => {
      if (await this.hasWork()) throw new Error("There are changes you did not keep. Keep or discard them first.");
      this.onClose?.();
      return {};
    },
    "project.routes": () => projectRoutes(this.project, this.servers.get(this.active)?.state.url),
    "agents.list": (p) => this.agents.list(p.refresh),
    "agents.setup": (p) => this.agents.setup(p.id, p.action),
    "agents.cancelSetup": (p) => { this.agents.cancelSetup(p.id); return {}; },
    "agents.add": async (p) => { await this.agents.add(p); return this.agents.list(); },
    "agents.remove": async (p) => { await this.agents.remove(p.id); return this.agents.list(); },
    "chat.send": (p) => this.send(p),
    "chat.cancel": (p) => { this.live.get(p.thread)?.session.cancel(); return {}; },
    "chat.permission": (p) => {
      this.asks.get(p.id)?.respond(p.id.slice(p.id.indexOf(":") + 1), p.option);
      this.asks.delete(p.id);
      this.emit({ event: "permission-done", data: { id: p.id } });
      return {};
    },
    "chat.threads": () => [...this.threads.values()],
    "chat.undo": (p) => this.undo(p),
    "workspace.start": (p) => this.startWorkspace(p),
    "workspace.diff": async () => { const { files, patch } = await this.ws.changes(this.ws.get(this.active)); return { files: mark(files), patch }; },
    "workspace.keep": async () => {
      const w = this.ws.get(this.active);
      if (this.busy.has(w.id)) throw new Error("Wait for the agent to finish first.");
      if (w.id === "checkout") { w.base = await w.snapshots.take(); return { ok: true as const, files: [] }; }
      const r = await this.ws.applyTo(w, this.ws.checkout);
      if (r.ok) this.emit({ event: "checkout-changed", data: {} });
      return r;
    },
    "workspace.discard": async () => {
      for (const id of [...this.sets.keys()]) await this.discardVariants(id);
      await this.closeSession();
      const info = await this.info();
      this.emit({ event: "project", data: info });
      return info;
    },
    "server.restart": async (p) => {
      const s = this.server(this.ws.get(p.workspace));
      if (s.state.status === "running" && !s.state.owned) throw new Error("You started this server yourself, so restart it in your terminal.");
      if (!this.command) throw new Error("No start command was found.");
      await s.start(this.command);
      return this.info();
    },
    "server.logs": (p) => ({ logs: this.servers.get(p.workspace)?.logs ?? "" }),
    "canvas.tool": async (p) => ({ text: await callCanvas(p.name, p.args, this.canvas, () => this.selection) }),
    "canvas.get": (p) => this.canvas.get(p.file),
    "canvas.apply": async (p) => { const { state, inverse } = await this.canvas.apply(p.file, p.ops, "you"); return { doc: state.doc, inverse }; },
    "canvas.saveImage": async (p) => ({ src: await this.canvas.asset(p.dataUrl) }),
    "canvas.readImage": async (p) => ({ dataUrl: await this.canvas.readAsset(p.src) }),
    "variants.create": (p) => this.createVariants(p),
    "variants.list": () => [...this.sets.keys()].map((id) => this.publicSet(id)),
    "variants.captured": async (p) => {
      this.captures.get(`${p.set}/${p.variant}`)?.();
      const { set, v } = this.variant(p);
      // Free the memory. Opening the variant starts its server again.
      if (set.mode === "servers" && v.workspace) { await this.servers.get(v.workspace)?.stop(); v.url = undefined; this.variantsChanged(); }
      return {};
    },
    "variants.tweak": async (p) => { await this.tweakVariant(p); return {}; },
    "variants.show": (p) => this.showVariant(p),
    "variants.use": (p) => this.useVariant(p),
    "variants.discard": async (p) => { await this.discardVariants(p.set); return {}; },
    "comments.list": async (p) => { const s = await this.store(p.repo); return this.git(async () => ({ events: await s.list(), author: s.author() })); },
    "comments.add": async (p) => {
      const s = await this.store(p.repo);
      await this.git(() => s.add(p.events));
      return {};
    },
    "comments.check": async (p) => { try { await (await this.store(p.repo)).list(); return { ok: true }; } catch (e) { return { ok: false, message: explainGitError(e) }; } },
    "comments.canvas": async (p) => { const s = await this.store(p.repo); return this.git(async () => ({ doc: await s.canvas(p.file) })); },
  };

  call(method: string, params: any): Promise<unknown> {
    const h = Object.hasOwn(this.handlers, method) ? (this.handlers as any)[method] : null;
    if (!h) return Promise.reject(new Error(`Unknown request "${method}".`));
    return Promise.resolve().then(() => h(params ?? {}));
  }

  currentSelection() { return this.selection; }

  /** Stop everything we started. After stays on disk if it holds unkept work. */
  get inSession() { return this.mode !== "none"; }
  /** Something would be interrupted or left behind by stopping now. */
  async hasWork(): Promise<boolean> {
    if (this.busy.size || this.sets.size) return true;
    const after = this.ws.after;
    return !!after && (await this.ws.changes(after).then((c) => c.files.length > 0, () => true));
  }
  async close(): Promise<{ kept?: string }> {
    this.closed = true;
    this.unwatch(); this.canvas.close(); this.agents.close();
    for (const l of this.live.values()) l.session.close();
    for (const s of this.sets.values()) if (s.mode === "servers") for (const v of s.variants) if (v.workspace) { await this.servers.get(v.workspace)?.stop(); await this.ws.discard(v.workspace).catch(() => {}); }
    await Promise.all([...this.servers.values()].map((s) => s.stop()));
    const after = this.ws.after;
    if (!after) return {};
    if ((await this.ws.changes(after)).files.length) return { kept: after.root };
    await this.ws.discard(after.id);
    return {};
  }
}

const mark = (files: FileChange[]): TurnFile[] => files.map((f) => ({ ...f, sensitive: isSensitive(f.path) }));

/** Any answer will do: a sign-in page or an error is still a running site. */
const answers = (url: string) => fetch(url, { signal: AbortSignal.timeout(8000), redirect: "manual" }).then(() => true, () => false);

/** One spelling for this computer, so the same site is never taken for two. */
function local(url: string): string {
  let u: URL;
  try { u = new URL(url); } catch { throw new Error("Enter a web address such as http://localhost:3000."); }
  if (/^(127\.0\.0\.1|0\.0\.0\.0|\[::1?\])$/.test(u.hostname)) u.hostname = "localhost";
  if (!/^https?:$/.test(u.protocol)) throw new Error("Enter a web address such as http://localhost:3000.");
  return u.origin;
}
