import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { isBadSourceHint, originalPosition, resolveLocalFrame } from "../dist/sourcemap.js";
import { buildPrompt } from "../dist/prompt.js";

// Generated line 1 is source line 5; generated line 2, column 5 onward, is source line 8.
const MAPPINGS = "AAIA;IAGA";
const map = (source, more = {}) => JSON.stringify({ version: 3, sources: [source], mappings: MAPPINGS, ...more });
const inline = (json) => `run()\nrun()\n//# sourceMappingURL=data:application/json;charset=utf-8;base64,${Buffer.from(json).toString("base64")}\n`;

async function workspace(t) {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(), "chromo-m-")));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = path.join(dir, "site");
  const put = async (file, body = "x\n") => { const full = path.resolve(root, file); await mkdir(path.dirname(full), { recursive: true }); await writeFile(full, body); return full; };
  await put("src/app/page.tsx");
  const at = (file, line = 2, column = 5) => resolveLocalFrame(root, { url: /^[a-z-]+:/.test(file) ? file : pathToFileURL(path.resolve(root, file)).href, line, column });
  return { dir, root, put, at };
}

test("positions are read from flat and sectioned maps", () => {
  const flat = JSON.parse(map("a.ts"));
  assert.deepEqual(originalPosition(flat, 1, 1), { source: "a.ts", line: 5 });
  assert.deepEqual(originalPosition(flat, 2, 9), { source: "a.ts", line: 8 });
  assert.equal(originalPosition(flat, 9, 1), null);
  const sections = { sections: [{ offset: { line: 0, column: 0 }, map: flat }, { offset: { line: 10, column: 0 }, map: JSON.parse(map("b.ts", { sourceRoot: "lib" })) }] };
  assert.deepEqual(originalPosition(sections, 12, 5), { source: "lib/b.ts", line: 8 });
});

test("compiled server files are mapped back through their source maps", async (t) => {
  const w = await workspace(t);
  const source = pathToFileURL(path.join(w.root, "src/app/page.tsx")).href;
  await w.put(".next/server/app/page.js", "a\nb\n//# sourceMappingURL=page.js.map\n");
  await w.put(".next/server/app/page.js.map", map(source));
  const want = { file: "src/app/page.tsx", line: 8 };
  assert.deepEqual(await w.at(".next/server/app/page.js"), want);
  const file = pathToFileURL(path.join(w.root, ".next/server/app/page.js")).href;
  assert.deepEqual(await w.at(`about://React/Server/${file}?42`), want);
  await w.put(".next/server/chunks/ssr/c.js", inline(map("webpack://_N_E/./src/app/page.tsx")));
  assert.deepEqual(await w.at(".next/server/chunks/ssr/c.js"), want);
  await w.put(".next/server/chunks/ssr/t.js", inline(map("turbopack:///[project]/src/app/page.tsx")));
  assert.deepEqual(await w.at(".next/server/chunks/ssr/t.js"), want);
  await w.put(".next/server/chunks/ssr/no-map.js", "run()\n");
  assert.equal(await w.at(".next/server/chunks/ssr/no-map.js"), null);
});

test("served http modules are found on disk", async (t) => {
  const w = await workspace(t);
  await w.put(".next/static/chunks/app.js", inline(map("../../../src/app/page.tsx")));
  await w.put("dist/assets/index.js", "a\nb\n");
  await w.put("dist/assets/index.js.map", map("../../src/app/page.tsx"));
  const want = { file: "src/app/page.tsx", line: 8 };
  assert.deepEqual(await w.at("http://localhost:3000/_next/static/chunks/app.js?v=1"), want);
  assert.deepEqual(await w.at("http://localhost:4173/assets/index.js"), want);
  // A source file served by Vite has compiled line numbers and no map on disk.
  assert.equal(await w.at("http://localhost:5173/src/app/page.tsx"), null);
  assert.equal(await w.at("http://localhost:3000/nothing.js"), null);
});

test("real source files are used as they are", async (t) => {
  const w = await workspace(t);
  assert.deepEqual(await w.at("src/app/page.tsx", 12), { file: "src/app/page.tsx", line: 12 });
  // The line of a webpack module is a compiled one.
  assert.deepEqual(await w.at("webpack-internal:///(rsc)/./src/app/page.tsx"), { file: "src/app/page.tsx", line: null });
  assert.deepEqual(await w.at("about://React/Server/webpack-internal:///(rsc)/./src/app/page.tsx?3"), { file: "src/app/page.tsx", line: null });
  assert.equal(await w.at("webpack-internal:///(rsc)/./node_modules/next/x.js"), null);
});

test("nothing outside the workspace is read or returned", async (t) => {
  const w = await workspace(t);
  const secret = await w.put("../outside/secret.tsx");
  await w.put("../outside/x.js.map", map(pathToFileURL(path.join(w.root, "src/app/page.tsx")).href));
  await symlink(secret, path.join(w.root, "src/link.tsx"));
  assert.equal(await w.at(secret), null);
  assert.equal(await w.at("src/link.tsx"), null);
  assert.equal(await w.at("../outside/secret.tsx"), null);
  assert.equal(await w.at("webpack-internal:///./../outside/secret.tsx"), null);
  assert.equal(await w.at("http://localhost:3000/..%2F..%2Foutside%2Fsecret.tsx"), null);
  assert.equal(await w.at("http://localhost:3000/@fs" + secret), null);
  // Neither a map outside, nor a map that names a file outside.
  await w.put("dist/a.js", "a\nb\n//# sourceMappingURL=../../outside/x.js.map\n");
  assert.equal(await w.at("dist/a.js"), null);
  await w.put("dist/b.js", inline(map("../../outside/secret.tsx")));
  assert.equal(await w.at("dist/b.js"), null);
});

test("compiled locations are not source hints", () => {
  for (const s of [".next/server/app/page.js:1", "/_next/static/chunks/a.js", "dist/static/chunks/a.js", "about://React/Server/file:///x.tsx", "webpack-internal:///./a.tsx", "turbopack:///a.tsx", "rsc://React/x"]) assert.equal(isBadSourceHint(s), true, s);
  for (const s of ["src/chunks/Button.tsx:4", "app/page.tsx:1", "src/components/Card.vue"]) assert.equal(isBadSourceHint(s), false, s);
});

test("the prompt names the call site and leaves out compiled hints", () => {
  const page = { url: "http://x/" };
  const both = buildPrompt("Hi", { ...page, source: "src/Button.tsx:3", callSite: "src/Home.tsx:9" });
  assert.match(both, /Likely source: src\/Button\.tsx:3\nUsed at: src\/Home\.tsx:9\n/);
  assert.doesNotMatch(buildPrompt("Hi", { ...page, source: "src/a.tsx:1", callSite: "src/a.tsx:1" }), /Used at/);
  assert.doesNotMatch(buildPrompt("Hi", { ...page, source: ".next/server/chunks/a.js:1", callSite: "webpack-internal:///./b.tsx" }), /Likely source|Used at/);
});
