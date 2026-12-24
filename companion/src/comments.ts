/** Comments on the `chromo/comments` branch, using plain Git and normal pushes. */
import { mkdir, access } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { run, ExecError } from "./exec.js";
import { parseEvent, type CommentEvent } from "./comments-model.js";
import { parseCanvas, type CanvasDoc } from "./canvas-model.js";

export const BRANCH = "chromo/comments";

/**
 * chromo.json comes from a website, so its repo address is untrusted. Only
 * HTTPS and git@host:path are accepted: ext::, file:// and values that look
 * like options could otherwise make Git run a command or read local files.
 */
export function checkRepoUrl(url: string): string {
  const u = url.trim();
  if (/[\s\0]/.test(u) || u.length > 500) throw new Error("That repository address is not valid.");
  if (/^git@[A-Za-z0-9][A-Za-z0-9.-]*:[A-Za-z0-9_][A-Za-z0-9_./~-]*$/.test(u) && !u.includes("..")) return u;
  let p: URL;
  try { p = new URL(u); } catch { throw new Error("Only https:// and git@ repository addresses are allowed."); }
  if (p.protocol !== "https:") throw new Error("Only https:// and git@ repository addresses are allowed.");
  if (p.username || p.password) throw new Error("The repository address must not contain a login.");
  if (!/^[A-Za-z0-9]/.test(p.hostname)) throw new Error("That repository address is not valid.");
  return p.href;
}

/** Repo-relative path from an untrusted pointer. */
export function checkRepoPath(p: string): string {
  if (typeof p !== "string" || p.length > 300 || p.startsWith("/") || p.startsWith("-") || p.split("/").includes("..") || !/^[\w./ -]+\.canvas\.json$/.test(p)) {
    throw new Error("The pointer's canvas path is not valid.");
  }
  return p;
}

const same = (a: string) => a.replace(/^git@([^:]+):/, "https://$1/").replace(/\.git\/?$/, "").replace(/\/$/, "").toLowerCase();
export const sameRepo = (a: string, b: string) => same(a) === same(b);

export function explainGitError(e: unknown): string {
  const t = e instanceof ExecError ? e.stderr : String((e as Error)?.message ?? e);
  if (/Authentication failed|could not read Username|Permission denied \(publickey|terminal prompts disabled|HTTP Basic: Access denied/i.test(t)) return "Git is not signed in to this repository. Sign in with Git, then try again, or export a comment file instead.";
  if (/Could not resolve host|Connection timed out|Failed to connect|Network is unreachable/i.test(t)) return "The Git host could not be reached. Connect to your VPN or network, then try again.";
  if (/not found|does not exist|does not appear to be a git repository/i.test(t)) return "That repository was not found, or you do not have access to it.";
  if (/protected branch|pre-receive hook declined|GH006|GL-HOOK-ERR|push rule|not allowed to push/i.test(t)) return `Your Git host refused the push: ${t.match(/remote: (.+)/)?.[1] ?? "a repository rule blocked it"}. Your comments are saved here and can be exported.`;
  if (/403|write access|denied to/i.test(t)) return "You can view this repository but not send comments. Ask an owner for access, or export a comment file.";
  return t.trim().slice(-400);
}

export class CommentStore {
  private dir: string;
  private ready: Promise<void> | null = null;
  private tail: Promise<unknown> = Promise.resolve();
  private env: Record<string, string>;

  /** `remote` must already be checked, or come from the user's own Git config. */
  constructor(private remote: string, stateDir: string, private identity: { name: string; email: string }) {
    this.dir = path.join(stateDir, "comments", createHash("sha256").update(remote).digest("hex").slice(0, 16));
    this.env = {
      GIT_TERMINAL_PROMPT: "0", GIT_INDEX_FILE: path.join(this.dir, "chromo-index"),
      GIT_AUTHOR_NAME: identity.name, GIT_AUTHOR_EMAIL: identity.email, GIT_COMMITTER_NAME: identity.name, GIT_COMMITTER_EMAIL: identity.email,
    };
  }

  private git(args: string[], input?: string) {
    return run("git", [`--git-dir=${this.dir}`, "-c", "core.hooksPath=/dev/null", "-c", "protocol.ext.allow=never", ...args], { env: this.env, input, timeout: 60_000 });
  }

  private init() {
    return (this.ready ??= (async () => {
      if (!(await access(path.join(this.dir, "HEAD")).then(() => true, () => false))) {
        await mkdir(this.dir, { recursive: true });
        await this.git(["init", "-q", "--bare"]);
      }
    })());
  }

  /** Latest commit on the comments branch, or null if it does not exist yet. */
  private async fetch(): Promise<string | null> {
    await this.init();
    const heads = await this.git(["ls-remote", "--heads", "--end-of-options", this.remote, `refs/heads/${BRANCH}`]);
    if (!heads.stdout.trim()) return null;
    await this.git(["fetch", "-q", "--no-tags", "--no-recurse-submodules", "--end-of-options", this.remote, `+refs/heads/${BRANCH}:refs/chromo/comments`]);
    return (await this.git(["rev-parse", "refs/chromo/comments"])).stdout.trim();
  }

  async list(): Promise<CommentEvent[]> {
    const head = await this.fetch();
    if (!head) return [];
    const files = (await this.git(["ls-tree", "-r", "-z", head, "comments/"])).stdout.split("\0").filter(Boolean);
    const shas = files.map((l) => l.match(/^100644 blob ([0-9a-f]+)\tcomments\/.+\.json$/)?.[1]).filter((x): x is string => !!x);
    if (!shas.length) return [];
    const raw = (await this.git(["cat-file", "--batch"], shas.join("\n") + "\n")).stdout;
    // Each record is one line of JSON after a "<sha> blob <size>" header.
    return raw.split("\n").filter((l) => l.startsWith("{")).map((l) => { try { return parseEvent(JSON.parse(l)); } catch { return null; } })
      .filter((e): e is CommentEvent => e !== null);
  }

  /** Add events with a normal push, retrying if someone else pushed first. */
  add(events: CommentEvent[]): Promise<void> {
    const job = this.tail.then(async () => {
      if (!events.length) return;
      for (let attempt = 0; ; attempt++) {
        const parent = await this.fetch();
        await this.git(parent ? ["read-tree", parent] : ["read-tree", "--empty"]);
        for (const e of events) {
          const clean = parseEvent(e);
          if (!clean) throw new Error("That comment is not valid.");
          const sha = (await this.git(["hash-object", "-w", "--stdin"], JSON.stringify(clean) + "\n")).stdout.trim();
          await this.git(["update-index", "--add", "--cacheinfo", `100644,${sha},comments/${clean.thread}/${clean.id}.json`]);
        }
        const tree = (await this.git(["write-tree"])).stdout.trim();
        if (parent && (await this.git(["rev-parse", `${parent}^{tree}`])).stdout.trim() === tree) return; // already there
        const commit = (await this.git(["commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", "Add Chromo comments [skip ci]"])).stdout.trim();
        try {
          await this.git(["push", "-q", "--end-of-options", this.remote, `${commit}:refs/heads/${BRANCH}`]);
          return;
        } catch (e) {
          const t = e instanceof ExecError ? e.stderr : "";
          const raced = /non-fast-forward|fetch first|cannot lock ref|failed to update ref|stale info|incorrect old value|reference already exists/i.test(t) && !/hook declined|protected/i.test(t);
          if (!raced || attempt >= 14) throw e;
          await new Promise((r) => setTimeout(r, Math.random() * 120 * (attempt + 1)));
        }
      }
    });
    this.tail = job.catch(() => {});
    return job;
  }

  /** Read one canvas file from the repo's default branch without cloning it. */
  async canvas(file: string): Promise<CanvasDoc> {
    await this.init();
    const p = checkRepoPath(file);
    await this.git(["fetch", "-q", "--depth=1", "--filter=blob:none", "--no-tags", "--no-recurse-submodules", "--end-of-options", this.remote, "+HEAD:refs/chromo/head"]);
    try { return parseCanvas((await this.git(["show", `refs/chromo/head:${p}`])).stdout); }
    catch (e) {
      if (!(e instanceof ExecError)) throw e;
      // Partial clones fetch a missing blob on demand only from a named remote.
      await this.git(["fetch", "-q", "--depth=1", "--no-tags", "--no-recurse-submodules", "--refetch", "--end-of-options", this.remote, "+HEAD:refs/chromo/head"]);
      return parseCanvas((await this.git(["show", `refs/chromo/head:${p}`])).stdout);
    }
  }

  author(): string { return this.identity.name; }
}

export async function gitIdentity(cwd: string): Promise<{ name: string; email: string } | null> {
  const get = async (k: string) => (await run("git", ["config", "--get", k], { cwd, ok: [1] })).stdout.trim();
  const [name, email] = await Promise.all([get("user.name"), get("user.email")]);
  return name && email ? { name, email } : null;
}

export async function originUrl(cwd: string): Promise<string | null> {
  return (await run("git", ["config", "--get", "remote.origin.url"], { cwd, ok: [1] }).catch(() => ({ stdout: "" }))).stdout.trim() || null;
}

export const eventId = () => randomUUID().replace(/-/g, "").slice(0, 20);
