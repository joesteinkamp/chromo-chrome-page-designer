/**
 * File snapshots kept in a private Git directory outside the project. They
 * power undo, diffs, Keep and variants without touching the project's own
 * history, index or stash, and they work in projects that do not use Git.
 */
import { mkdir, writeFile, access } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { run, ExecError, NO_HOOKS, WINDOWS } from "./exec.js";

/** Files servers generate that belong in no one's diff. */
const GENERATED = ["next-env.d.ts", "*.tsbuildinfo", ".next", ".nuxt", ".svelte-kit", ".turbo", ".astro", ".vite", ".DS_Store"];

export interface FileChange { path: string; status: "added" | "modified" | "deleted" }

export class Snapshots {
  private gitDir: string;
  private ready: Promise<void> | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private root: string, stateDir: string) {
    this.gitDir = path.join(stateDir, "snapshots", createHash("sha256").update(root).digest("hex").slice(0, 16));
  }

  private git(args: string[], opts: { input?: string; ok?: number[] } = {}) {
    // core.hooksPath and filters are pinned so project config cannot run code here.
    return run("git", [
      `--git-dir=${this.gitDir}`, `--work-tree=${this.root}`,
      "-c", NO_HOOKS, "-c", "core.autocrlf=false", "-c", "core.quotepath=false", "-c", "gc.auto=0", "-c", "core.fsmonitor=false",
      ...(WINDOWS ? ["-c", "core.longpaths=true"] : []),
      ...args,
    ], { cwd: this.root, env: { GIT_INDEX_FILE: undefined, GIT_DIR: undefined, GIT_WORK_TREE: undefined }, ...opts });
  }

  private init(): Promise<void> {
    return (this.ready ??= (async () => {
      const fresh = await access(path.join(this.gitDir, "HEAD")).then(() => false, () => true);
      if (fresh) {
        await mkdir(this.gitDir, { recursive: true });
        await this.git(["init", "-q"]);
      }
      await mkdir(path.join(this.gitDir, "info"), { recursive: true });
      await writeFile(path.join(this.gitDir, "info", "exclude"), ["node_modules", ".git", ".env", ".env.*", "!.env.example", ...GENERATED].join("\n") + "\n");
    })());
  }

  /** Record the current files. Returns an id for later comparison. */
  take(): Promise<string> {
    const job = this.queue.then(async () => {
      await this.init();
      await this.git(["add", "-A", "--ignore-errors", "."], { ok: [1] });
      return (await this.git(["write-tree"])).stdout.trim();
    });
    this.queue = job.catch(() => {});
    return job;
  }

  async changes(from: string, to: string): Promise<FileChange[]> {
    const out = (await this.git(["diff", "--name-status", "--no-renames", "-z", from, to])).stdout.split("\0");
    const list: FileChange[] = [];
    for (let i = 0; i + 1 < out.length; i += 2) {
      list.push({ path: out[i + 1], status: out[i] === "A" ? "added" : out[i] === "D" ? "deleted" : "modified" });
    }
    return list;
  }

  async patch(from: string, to: string, paths: string[] = []): Promise<string> {
    if (from === to) return "";
    return (await this.git(["diff", "--binary", "--no-renames", "--no-color", "--no-ext-diff", "--no-textconv", from, to, "--", ...paths])).stdout;
  }

  async read(tree: string, file: string): Promise<string | null> {
    try { return (await this.git(["show", `${tree}:${file}`])).stdout; } catch { return null; }
  }

  /**
   * Take the files from `after` back to `before`, leaving other edits alone.
   * Changes nothing and reports the files if someone has since edited the same lines.
   */
  async revert(before: string, after: string, paths: string[] = []): Promise<{ ok: true; files: string[] } | { ok: false; conflicts: string[] }> {
    const patch = await this.patch(after, before, paths);
    if (!patch) return { ok: true, files: [] };
    return applyPatch(this.root, patch);
  }

  apply(patch: string) { return applyPatch(this.root, patch); }
}

/** Apply a patch to a folder, all or nothing. Works outside Git too. */
export async function applyPatch(root: string, patch: string, reverse = false): Promise<{ ok: true; files: string[] } | { ok: false; conflicts: string[] }> {
  const files = [...patch.matchAll(/^diff --git a\/(.*?) b\/\1$/gm)].map((m) => m[1]);
  if (!patch.trim()) return { ok: true, files };
  // GIT_CEILING_DIRECTORIES makes git treat `root` as a plain folder, so paths
  // stay relative to it even inside a larger repository.
  const env = { GIT_DIR: undefined, GIT_WORK_TREE: undefined, GIT_INDEX_FILE: undefined, GIT_CEILING_DIRECTORIES: path.dirname(root) };
  const args = ["-c", NO_HOOKS, "-c", "core.autocrlf=false", ...(WINDOWS ? ["-c", "core.longpaths=true"] : []), "apply", "--whitespace=nowarn", "-p1", ...(reverse ? ["-R"] : [])];
  try {
    await run("git", [...args, "--check", "-"], { cwd: root, env, input: patch });
  } catch (e) {
    const err = e instanceof ExecError ? e.stderr : String(e);
    const conflicts = [...new Set([...err.matchAll(/^error: (?:patch failed: )?(.+?)(?::\d+|: .*)$/gm)].map((m) => m[1]))];
    return { ok: false, conflicts: conflicts.length ? conflicts : files };
  }
  await run("git", [...args, "-"], { cwd: root, env, input: patch });
  return { ok: true, files };
}
