/**
 * Before is the user's checkout. After and each variant are separate Git
 * worktrees, or the checkout itself in in-place mode.
 */
import { cp, mkdir, rm, readdir, lstat, stat, readlink, symlink, copyFile, access, readFile } from "node:fs/promises";
import path from "node:path";
import { NO_HOOKS, run, runShell, WINDOWS } from "./exec.js";
import { Snapshots, applyPatch, type FileChange } from "./snapshots.js";

export interface Workspace {
  id: string;
  kind: "checkout" | "after" | "variant";
  label: string;
  /** Repository root (or project folder without Git) */
  root: string;
  /** Project folder inside `root` */
  cwd: string;
  snapshots: Snapshots;
  /** Snapshot this workspace started from */
  base: string;
}

export interface StartOptions { copyEnv?: boolean; setupCommand?: string }

const exists = (p: string) => access(p).then(() => true, () => false);
const sameFile = (a: string, b: string) => Promise.all([readFile(a), readFile(b)]).then(([x, y]) => x.equals(y), () => false);

/**
 * Windows links hold full paths, so a plain copy would point After back into
 * Before. Links into the source tree are pointed at the new one. Junctions
 * need no special rights, unlike symlinks.
 */
export async function copyLink(src: string, dst: string, fromRoot: string, toRoot: string): Promise<void> {
  const target = path.resolve(path.dirname(src), await readlink(src)), rel = path.relative(fromRoot, target);
  const inside = !rel.startsWith("..") && !path.isAbsolute(rel), to = inside ? path.join(toRoot, rel) : target;
  const st = await stat(src).catch(() => null);
  if (st?.isFile()) return copyFile(src, dst);
  if (st) await symlink(to, dst, "junction"); // a broken link is left out
}
export async function copyTreeRelinked(from: string, to: string, fromRoot = from, toRoot = to): Promise<void> {
  await mkdir(to, { recursive: true });
  for (const e of await readdir(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isSymbolicLink()) await copyLink(a, b, fromRoot, toRoot);
    else if (e.isDirectory()) await copyTreeRelinked(a, b, fromRoot, toRoot);
    else await copyFile(a, b);
  }
}

/** Copy a folder without duplicating disk blocks where the disk allows it. */
export async function cloneTree(from: string, to: string, roots?: [string, string]): Promise<"clone" | "copy"> {
  await mkdir(path.dirname(to), { recursive: true });
  if (WINDOWS) {
    await copyTreeRelinked(from, to, ...(roots ?? [from, to]));
    return "copy";
  }
  if (process.platform === "darwin") {
    try { await run("/bin/cp", ["-cR", from, to]); return "clone"; }
    catch { await rm(to, { recursive: true, force: true }); }
  } else if (process.platform === "linux") {
    try { await run("cp", ["-R", "--reflink=always", from, to]); return "clone"; }
    catch { await rm(to, { recursive: true, force: true }); }
  }
  // Never hard link: linked files share contents and After could corrupt Before.
  await cp(from, to, { recursive: true, verbatimSymlinks: true });
  return "copy";
}

export class Workspaces {
  readonly checkout: Workspace;
  private all = new Map<string, Workspace>();

  private constructor(readonly project: string, readonly root: string, readonly isGit: boolean, private stateDir: string) {
    this.checkout = { id: "checkout", kind: "checkout", label: "Before", root, cwd: project, snapshots: new Snapshots(root, stateDir), base: "" };
    this.all.set("checkout", this.checkout);
  }

  static async open(project: string, stateDir: string): Promise<Workspaces> {
    let root = project, isGit = false;
    try {
      root = path.normalize((await run("git", ["rev-parse", "--show-toplevel"], { cwd: project })).stdout.trim());
      await run("git", ["rev-parse", "--verify", "HEAD"], { cwd: project });
      isGit = true;
    } catch { root = project; }
    return new Workspaces(project, root, isGit, stateDir);
  }

  get(id: string): Workspace {
    const w = this.all.get(id);
    if (!w) throw new Error("That workspace is no longer open.");
    return w;
  }
  list(): Workspace[] { return [...this.all.values()]; }
  get after(): Workspace | undefined { return this.list().find((w) => w.kind === "after"); }

  /** Ignored .env files, which are only copied if the user agrees. */
  async envFiles(from = this.checkout): Promise<string[]> {
    if (!this.isGit) return [];
    return (await this.ignored(from)).filter((f) => /^\.env(\..+)?$/.test(path.basename(f)));
  }

  private async ignored(w: Workspace): Promise<string[]> {
    const out = await run("git", ["ls-files", "-o", "-i", "--exclude-standard", "--directory", "-z"], { cwd: w.root });
    return out.stdout.split("\0").filter(Boolean).map((f) => f.replace(/\/$/, ""));
  }

  /** Create a worktree that starts from everything currently in `from`. */
  async create(id: string, kind: "after" | "variant", label: string, opts: StartOptions, from: Workspace = this.after ?? this.checkout): Promise<Workspace> {
    if (!this.isGit) throw new Error("Before and After need a Git project with at least one commit. Use in-place mode instead.");
    const root = path.join(this.stateDir, "worktrees", `${path.basename(this.root)}-${id}`);
    if (await exists(root)) throw new Error(`${root} already exists.`);
    await mkdir(path.dirname(root), { recursive: true });
    await run("git", ["-c", NO_HOOKS, ...(WINDOWS ? ["-c", "core.longpaths=true"] : []), "worktree", "add", "--detach", root, "HEAD"], { cwd: this.root });
    try {
      await this.copyWorkingState(from.root, root);
      const ignored = await this.ignored(from);
      const deps = ignored.filter((f) => path.basename(f) === "node_modules");
      for (const dir of deps) {
        const target = path.join(root, dir);
        const st = await lstat(path.join(from.root, dir));
        if (st.isSymbolicLink()) {
          if (WINDOWS) await copyLink(path.join(from.root, dir), target, from.root, root);
          else await symlink(await readlink(path.join(from.root, dir)), target);
          continue;
        }
        await cloneTree(path.join(from.root, dir), target, [from.root, root]);
      }
      if (opts.copyEnv) {
        for (const f of await this.envFiles(from)) {
          await mkdir(path.dirname(path.join(root, f)), { recursive: true });
          await copyFile(path.join(from.root, f), path.join(root, f));
        }
      }
      const w: Workspace = {
        id, kind, label, root, cwd: path.join(root, path.relative(this.root, this.project)),
        snapshots: new Snapshots(root, this.stateDir), base: "",
      };
      if (opts.setupCommand) await runShell(opts.setupCommand, { cwd: w.cwd, timeout: 600_000 });
      w.base = await w.snapshots.take();
      this.all.set(id, w);
      return w;
    } catch (e) {
      await this.removeTree(root);
      throw e;
    }
  }

  /** `git worktree add` checks out HEAD only, so bring uncommitted work too. */
  private async copyWorkingState(from: string, to: string): Promise<void> {
    const diff = (await run("git", ["-c", "core.quotepath=false", "diff", "--name-only", "--no-renames", "-z", "HEAD"], { cwd: from })).stdout.split("\0");
    const untracked = (await run("git", ["ls-files", "-o", "--exclude-standard", "-z"], { cwd: from })).stdout.split("\0");
    // With core.autocrlf, worktree add writes CRLF where the checkout may hold LF, causing Keep conflicts.
    const tracked = WINDOWS ? (await run("git", ["ls-files", "-z"], { cwd: from })).stdout.split("\0") : [];
    for (const f of new Set([...diff, ...untracked, ...tracked].filter(Boolean))) {
      const src = path.join(from, f), dst = path.join(to, f);
      const st = await lstat(src).catch(() => null);
      if (!st) { await rm(dst, { force: true }); continue; }
      if (st.isDirectory()) continue; // submodule or nested repository
      await mkdir(path.dirname(dst), { recursive: true });
      await rm(dst, { force: true });
      if (st.isSymbolicLink()) {
        if (WINDOWS) await copyLink(src, dst, from, to);
        else await symlink(await readlink(src), dst);
      } else await copyFile(src, dst);
    }
  }

  async changes(w: Workspace): Promise<{ files: FileChange[]; patch: string; tree: string }> {
    const tree = await w.snapshots.take();
    if (!w.base) return { files: [], patch: "", tree };
    const all = await w.snapshots.changes(w.base, tree);
    // Two servers can each write the same new file (Next.js adds AGENTS.md).
    // A file the checkout already holds, byte for byte, is nothing to add.
    const there = w.kind === "checkout" ? [] : await Promise.all(all.map((f) => f.status === "added" && sameFile(path.join(w.root, f.path), path.join(this.checkout.root, f.path))));
    const files = all.filter((_f, i) => !there[i]);
    if (files.length === all.length) return { files, patch: await w.snapshots.patch(w.base, tree), tree };
    // No paths would mean every path.
    return { files, patch: files.length ? await w.snapshots.patch(w.base, tree, files.map((f) => `:(literal)${f.path}`)) : "", tree };
  }

  /** Apply a workspace's changes to another. Leaves both untouched on conflict. */
  async applyTo(from: Workspace, to: Workspace): Promise<{ ok: true; files: string[] } | { ok: false; conflicts: string[] }> {
    const { patch, tree } = await this.changes(from);
    const result = await applyPatch(to.root, patch);
    if (result.ok) from.base = tree;
    return result;
  }

  async discard(id: string): Promise<void> {
    const w = this.get(id);
    if (w.kind === "checkout") throw new Error("Your checkout cannot be discarded.");
    this.all.delete(id);
    await this.removeTree(w.root);
  }

  private async removeTree(root: string): Promise<void> {
    // Only ever delete folders this tool created.
    const safe = path.join(this.stateDir, "worktrees") + path.sep;
    if (!root.startsWith(safe)) throw new Error("Refusing to delete a folder outside the worktree area.");
    // git worktree remove may follow junctions into the user's files on Windows.
    if (!WINDOWS) await run("git", ["worktree", "remove", "--force", root], { cwd: this.root }).catch(() => {});
    await rm(root, { recursive: true, force: true, ...(WINDOWS ? { maxRetries: 10, retryDelay: 200 } : {}) });
    await run("git", ["worktree", "prune"], { cwd: this.root }).catch(() => {});
  }

  /** Worktrees left by a crash. Reported, not deleted: they may hold work. */
  async leftovers(): Promise<string[]> {
    const dir = path.join(this.stateDir, "worktrees");
    const names = await readdir(dir).catch(() => [] as string[]);
    const open = new Set(this.list().map((w) => w.root));
    return names.filter((n) => n.startsWith(path.basename(this.root) + "-")).map((n) => path.join(dir, n)).filter((p) => !open.has(p));
  }
}
