import test from "node:test";
import assert from "node:assert/strict";
import { applyOps, parseCanvas, serializeCanvas, resolveInstance, emptyCanvas } from "../dist/canvas-model.js";
import { foldComments, parseEvent } from "../dist/comments-model.js";
import { checkRepoUrl, checkRepoPath, sameRepo } from "../dist/comments.js";

const base = () => ({ ...emptyCanvas("t"), nodes: [{ id: "f", type: "frame", x: 0, y: 0, style: { gap: "8px" }, children: [{ id: "a", type: "text", text: "A" }, { id: "b", type: "rect" }] }] });

test("every edit can be undone exactly", () => {
  const start = base();
  const { doc, inverse } = applyOps(start, [
    { op: "update", id: "a", set: { text: "Z", name: "n", style: { color: "red" } } },
    { op: "update", id: "f", set: { style: { gap: null, padding: "4px" } } },
    { op: "move", id: "b", index: 0 },
    { op: "add", node: { id: "c", type: "ellipse" }, parent: "f", index: 0 },
    { op: "remove", id: "a" },
  ]);
  assert.equal(doc.nodes[0].id, "b");
  const back = applyOps(doc, inverse).doc;
  // Undoing a first style edit leaves an empty style object; ignore it.
  const norm = (d) => JSON.parse(serializeCanvas(d), (k, v) => (k === "style" && !Object.keys(v).length ? undefined : v));
  assert.deepEqual(norm(back), norm(start));
});
test("invalid canvases are rejected with a reason", () => {
  assert.throws(() => parseCanvas("{"), /not valid JSON/);
  assert.throws(() => parseCanvas('{"version":1,"nodes":[{"id":"a","type":"rect"},{"id":"a","type":"rect"}]}'), /share the id/);
  assert.throws(() => parseCanvas('{"version":1,"nodes":[{"id":"a","type":"blob"}]}'), /unknown type/);
  assert.throws(() => applyOps(base(), [{ op: "move", id: "f", parent: "f" }]), /inside itself/);
});
test("output does not depend on key order", () => {
  const a = serializeCanvas({ nodes: [{ type: "rect", y: 1, id: "q", x: 2 }], name: "n", version: 1 });
  const b = serializeCanvas({ version: 1, name: "n", nodes: [{ id: "q", type: "rect", x: 2, y: 1 }] });
  assert.equal(a, b);
});
test("instances apply overrides without changing the source", () => {
  const d = base();
  const inst = { id: "i", type: "instance", ref: "f", overrides: { a: { text: "Over", style: { color: "red" } } } };
  d.nodes.push(inst);
  const kids = resolveInstance(d, inst);
  assert.equal(kids[0].text, "Over"); assert.equal(kids[0].id, "i/a"); assert.equal(d.nodes[0].children[0].text, "A");
});
test("comments fold replies, resolves and deletes", () => {
  const anchor = { path: "/x?secret=1", viewport: { width: 1, height: 1 }, offset: { x: 0, y: 0 } };
  const mk = (id, kind, extra = {}, n = 0) => parseEvent({ id, thread: "t", at: `2026-01-01T00:00:0${n}Z`, author: "A", kind, ...extra });
  const ev = [mk("4", "resolve", { ref: "abc" }, 3), mk("1", "comment", { text: "hi", anchor }, 0), mk("2", "reply", { text: "yo" }, 1), mk("3", "reply", { text: "no" }, 2), mk("5", "delete", { target: "3" }, 4)];
  const [t] = foldComments([...ev, ev[0]]);
  assert.deepEqual(t.messages.map((m) => m.text), ["hi", "yo"]);
  assert.equal(t.resolvedRef, "abc"); assert.equal(t.anchor.path, "/x");
  assert.equal(parseEvent({ id: "../x", thread: "t", at: "2026-01-01", kind: "reopen" }), null);
});
test("untrusted repository addresses are checked", () => {
  for (const ok of ["https://gitlab.com/a/b.git", "git@github.com:a/b.git"]) assert.equal(checkRepoUrl(ok), ok);
  for (const bad of ["ext::sh -c id", "file:///etc", "--upload-pack=x", "http://x/y", "https://u:p@h/x", "git@-oProxyCommand=x:y", "/tmp/x", "git@h:../x", "ssh://h/x"]) assert.throws(() => checkRepoUrl(bad), undefined, bad);
  for (const bad of ["../a.canvas.json", "/a.canvas.json", "-x.canvas.json", "a.json"]) assert.throws(() => checkRepoPath(bad));
  assert.ok(sameRepo("git@github.com:a/b.git", "https://github.com/A/b"));
});
