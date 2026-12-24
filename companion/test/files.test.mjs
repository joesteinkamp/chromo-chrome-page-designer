import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, mkdir, access, stat, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { run } from "../dist/exec.js";
import { Workspaces } from "../dist/workspaces.js";
import { CommentStore, eventId, BRANCH } from "../dist/comments.js";
import { CanvasStore } from "../dist/canvas-store.js";

const has = (p) => access(p).then(() => true, () => false);
async function repo() {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(), "chromo-")));
  const root = path.join(dir, "app"), state = path.join(dir, "state");
  await mkdir(path.join(root, "node_modules/x"), { recursive: true });
  await writeFile(path.join(root, "a.css"), Array.from({ length: 30 }, (_, i) => `line${i}`).join("\n") + "\n");
  await writeFile(path.join(root, "gone.txt"), "bye\n");
  await writeFile(path.join(root, ".gitignore"), "node_modules\n.env\n");
  await writeFile(path.join(root, ".env"), "SECRET=1\n");
  await writeFile(path.join(root, "node_modules/x/i.js"), "original\n");
  const git = (...a) => run("git", ["-c", "user.name=T", "-c", "user.email=t@t.t", ...a], { cwd: root });
  await git("init", "-q"); await git("add", "-A"); await git("commit", "-qm", "one");
  return { dir, root, state, git };
}
const edit = async (f, a, b) => writeFile(f, (await readFile(f, "utf8")).replace(a, b));

test("After starts from uncommitted work, stays isolated, and Keep applies cleanly", async () => {
  const { root, state, git } = await repo();
  await edit(path.join(root, "a.css"), "line3", "mine3");
  await writeFile(path.join(root, "new file.txt"), "untracked\n");
  await run("rm", [path.join(root, "gone.txt")]);
  const ws = await Workspaces.open(root, state);
  assert.deepEqual(await ws.envFiles(), [".env"]);
  const after = await ws.create("t1", "after", "After", {});
  assert.match(await readFile(path.join(after.root, "a.css"), "utf8"), /mine3/);
  assert.ok(await has(path.join(after.root, "new file.txt")));
  assert.ok(!(await has(path.join(after.root, "gone.txt"))));
  assert.ok(!(await has(path.join(after.root, ".env"))), "env copied without consent");
  await writeFile(path.join(after.root, "node_modules/x/i.js"), "changed\n");
  assert.equal(await readFile(path.join(root, "node_modules/x/i.js"), "utf8"), "original\n");

  await edit(path.join(after.root, "a.css"), "line20", "agent20");
  await writeFile(path.join(after.root, "next-env.d.ts"), "generated\n");
  await writeFile(path.join(after.root, "added.css"), "x\n");
  const c = await ws.changes(after);
  assert.deepEqual(c.files.map((f) => f.path).sort(), ["a.css", "added.css"]);
  await edit(path.join(root, "a.css"), "line28", "ide28"); // a different line, meanwhile
  assert.ok((await ws.applyTo(after, ws.checkout)).ok);
  const css = await readFile(path.join(root, "a.css"), "utf8");
  assert.ok(/mine3/.test(css) && /agent20/.test(css) && /ide28/.test(css));
  assert.equal((await git("diff", "--cached", "--name-only")).stdout, "", "Keep must not stage");
  await ws.discard("t1");
  assert.ok(!(await has(after.root)));
  assert.equal((await git("worktree", "list")).stdout.trim().split("\n").length, 1);
});

test("Keep changes nothing when the same line was edited", async () => {
  const { root, state } = await repo();
  const ws = await Workspaces.open(root, state);
  const after = await ws.create("t2", "after", "After", { copyEnv: true });
  assert.ok(await has(path.join(after.root, ".env")));
  await edit(path.join(after.root, "a.css"), "line5", "agent5");
  await writeFile(path.join(after.root, "other.css"), "x\n");
  await edit(path.join(root, "a.css"), "line5", "ide5");
  const r = await ws.applyTo(after, ws.checkout);
  assert.equal(r.ok, false); assert.deepEqual(r.conflicts, ["a.css"]);
  assert.ok(!(await has(path.join(root, "other.css"))));
  await ws.discard("t2");
});

test("undo restores only the turn's files and works without Git", async () => {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(), "chromo-plain-")));
  const root = path.join(dir, "p"); await mkdir(root);
  await writeFile(path.join(root, "a.txt"), "1\n"); await writeFile(path.join(root, "b.txt"), "1\n");
  const ws = await Workspaces.open(root, path.join(dir, "state"));
  assert.equal(ws.isGit, false);
  const s = ws.checkout.snapshots, t0 = await s.take();
  await writeFile(path.join(root, "a.txt"), "2\n"); await writeFile(path.join(root, "c.txt"), "new\n");
  const t1 = await s.take();
  await writeFile(path.join(root, "b.txt"), "mine\n");
  assert.ok((await s.revert(t0, t1)).ok);
  assert.equal(await readFile(path.join(root, "a.txt"), "utf8"), "1\n");
  assert.equal(await readFile(path.join(root, "b.txt"), "utf8"), "mine\n");
  assert.ok(!(await has(path.join(root, "c.txt"))));
  await assert.rejects(ws.create("x", "after", "A", {}), /in-place/);
});

test("ten people can comment at once, and nothing else is pushed", async () => {
  const { dir, root, git } = await repo();
  const remote = path.join(dir, "remote.git");
  await run("git", ["init", "-q", "--bare", remote]); await git("push", "-q", remote, "HEAD:refs/heads/main");
  const stores = Array.from({ length: 10 }, (_, i) => new CommentStore(remote, path.join(dir, `s${i}`), { name: `P${i}`, email: `p${i}@x.y` }));
  await Promise.all(stores.map((s, i) => { const id = eventId(); return s.add([{ id, thread: id, at: new Date().toISOString(), author: `P${i}`, kind: "comment", text: `c${i}\nline`, anchor: { path: "/", viewport: { width: 1, height: 1 }, offset: { x: 0, y: 0 } } }]); }));
  assert.equal((await stores[0].list()).length, 10);
  const files = (await run("git", ["--git-dir", remote, "ls-tree", "-r", "--name-only", BRANCH])).stdout;
  assert.ok(!files.includes("a.css"));
});

test("canvas edits by a person and an agent both survive; broken files are kept", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "chromo-c-"));
  const seen = []; const s = new CanvasStore(dir, (st, by) => seen.push([by, st.error])); const f = "design/home.canvas.json";
  await s.apply(f, [{ op: "add", node: { id: "a", type: "rect", x: 0 } }, { op: "add", node: { id: "b", type: "rect", x: 0 } }], "you");
  await Promise.all(Array.from({ length: 20 }, (_, i) => s.apply(f, [{ op: "update", id: i % 2 ? "a" : "b", set: { x: i } }], i % 2 ? "you" : "agent")));
  const d = (await s.get(f)).doc; assert.deepEqual(d.nodes.map((n) => n.x), [19, 18]);
  await writeFile(path.join(dir, f), "{ broken");
  const bad = await s.get(f); assert.ok(bad.error); assert.equal(bad.doc.nodes.length, 2);
  await assert.rejects(s.apply(f, [{ op: "remove", id: "a" }], "you"), /Fix design/);
  assert.equal(await readFile(path.join(dir, f), "utf8"), "{ broken");
  await assert.rejects(s.apply("design/../x.canvas.json", [], "you"));
});
