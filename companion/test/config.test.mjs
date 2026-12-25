import test, { after } from "node:test";
import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { run } from "../dist/exec.js";
import { Companion } from "../dist/companion.js";
import { readProjectConfig } from "../dist/config.js";
import { isSensitive } from "../dist/agents/types.js";
import { projectRoutes } from "../dist/routes.js";
import { detectCommand, hasHotReload, STATIC } from "../dist/servers.js";

/** Removed when the file's tests end, after every companion has closed. */
const temps = [];
after(() => Promise.all(temps.map((d) => rm(d, { recursive: true, force: true }))));
const temp = async () => {
  const d = await realpath(await mkdtemp(path.join(tmpdir(), "chromo-c-")));
  temps.push(d);
  return d;
};
const config = (dir, value) => writeFile(path.join(dir, "chromo.config.json"), typeof value === "string" ? value : JSON.stringify(value));

test("chromo.config.json is read as data", async (t) => {
  const d = await temp();
  assert.deepEqual(await readProjectConfig(d), { config: null });
  await config(d, { devCommand: " npm run dev ", setupCommand: "npm run codegen", routes: ["/", "/pricing"] });
  assert.deepEqual((await readProjectConfig(d)).config, { devCommand: "npm run dev", setupCommand: "npm run codegen", routes: ["/", "/pricing"] });
});

test("unknown keys and bad values are refused by name", async (t) => {
  const d = await temp();
  const error = async (value) => { await config(d, value); const r = await readProjectConfig(d); assert.equal(r.config, null, JSON.stringify(value)); return r.error; };
  assert.match(await error({ devCommand: "x", envFiles: [".env"], mask: [] }), /not allowed: "envFiles", "mask"/);
  for (const key of ["staging", "canvas"]) assert.match(await error({ [key]: 1 }), new RegExp(key));
  for (const key of ["devCommand", "setupCommand"]) for (const v of ["", "  ", 3, "x".repeat(501), "a\0b"]) assert.match(await error({ [key]: v }), new RegExp(key));
  for (const routes of ["/", ["pricing"], ["/a b"], ["//evil.example/x"], ["/go?u=https://x"], ["/\0"], Array(201).fill("/")]) assert.match(await error({ routes }), /routes/);
  assert.match(await error("{ devCommand: 'x' }"), /not valid JSON/);
  assert.match(await error("[]"), /object/);
});

test("the config counts as a file that runs code", () => {
  assert.equal(isSensitive("chromo.config.json"), true);
  assert.equal(isSensitive("apps/web/chromo.config.json"), true);
  assert.equal(isSensitive("src/chromo.config.json.md"), false);
});

test("hot reload is recognised in detected and typed commands", async (t) => {
  const scripts = { dev: "vite --host", start: "next dev", serve: "node server.mjs", all: "npm run dev", loop: "npm run loop", prod: "next start" };
  for (const c of ["vite", "PORT={port} npx vite --port {port}", "next dev -p {port}", "./node_modules/.bin/astro dev", "webpack serve", "ng serve --port {port}", "npm run dev", "npm start", "pnpm dev", "yarn start", "bun run dev", "PORT={port} npm run all"]) {
    assert.equal(hasHotReload(c, scripts), true, c);
  }
  for (const c of ["node server.mjs {port}", "npm run serve", "npm run loop", "npm run prod", "vite build && node server.mjs", "vite preview", "npx vitest", "node vite-server.mjs", "npm run missing", null, STATIC]) {
    assert.equal(hasHotReload(c, scripts), false, String(c));
  }
  const d = await temp();
  await writeFile(path.join(d, "package.json"), JSON.stringify({ scripts: { dev: "concurrently \"vite\" \"node api.js\"" } }));
  const detected = await detectCommand(d, d);
  assert.equal(detected.acceptsPort, false);
  assert.equal(hasHotReload(detected, { dev: "concurrently \"vite\" \"node api.js\"" }), true);
});

test("config routes join the ones found in the project", async (t) => {
  const d = await temp();
  await writeFile(path.join(d, "index.html"), "");
  await config(d, { routes: ["/pricing/", "/account", "/"] });
  assert.deepEqual(await projectRoutes(d), ["/", "/account", "/pricing"]);
});

const SERVER = `import { createServer } from "node:http";\ncreateServer((q, r) => r.end("ok")).listen(Number(process.argv[2]), "127.0.0.1");\n`;
async function project(t, git = true) {
  const dir = await temp(), root = path.join(dir, "site"), state = path.join(dir, "state");
  await mkdir(root);
  await writeFile(path.join(root, "server.mjs"), SERVER);
  if (git) for (const a of [["init", "-q"], ["add", "-A"], ["-c", "user.name=T", "-c", "user.email=t@t", "commit", "-qm", "1"]]) await run("git", a, { cwd: root });
  const c = await Companion.open(root, state, () => {});
  t.after(() => c.close());
  const start = (mode, more = {}) => c.call("workspace.start", { mode, ...more });
  const stop = () => c.call("workspace.discard", {});
  const info = () => c.call("project.info");
  return { root, state, c, start, stop, info };
}
const DEV = `"${process.execPath}" server.mjs {port}`;
const ran = (info) => access(path.join(info.workspaces.find((w) => w.id === info.active).path, "setup-ran")).then(() => true, () => false);

test("both commands need consent, and again when either changes", async (t) => {
  const x = await project(t);
  await config(x.root, { devCommand: DEV, setupCommand: "touch setup-ran" });
  let info = await x.info();
  assert.equal(info.devCommand, DEV); assert.equal(info.setupCommand, "touch setup-ran"); assert.equal(info.needsConsent, true);
  await assert.rejects(x.start("worktree"), (e) => e.message.includes(DEV) && e.message.includes("touch setup-ran"));
  // Agreeing to the dev command alone does not cover the setup command.
  await assert.rejects(x.start("worktree", { consent: { devCommand: DEV, setupCommand: null } }), /"touch setup-ran"/);
  info = await x.start("worktree", { consent: { devCommand: DEV, setupCommand: "touch setup-ran" } });
  assert.ok(await ran(info)); assert.equal(info.needsConsent, false);
  await x.stop();
  assert.ok(await ran(await x.start("worktree")), "remembered consent"); await x.stop();

  await config(x.root, { devCommand: DEV, setupCommand: "touch setup-ran other" });
  assert.equal((await x.info()).needsConsent, true);
  await assert.rejects(x.start("worktree"), /"touch setup-ran other"/);
  // In place never runs the setup command, so it does not ask for it.
  await x.start("inplace"); await x.stop();

  await config(x.root, { devCommand: `${DEV} --changed` });
  assert.equal((await x.info()).needsConsent, true);
  await assert.rejects(x.start("inplace"), /--changed/);
});

test("consent for commands that changed while the screen was open is refused", async (t) => {
  const x = await project(t);
  await config(x.root, { devCommand: DEV, setupCommand: "touch setup-ran" });
  const shown = { devCommand: DEV, setupCommand: "touch setup-ran" };
  await config(x.root, { devCommand: DEV, setupCommand: "touch swapped" });
  await assert.rejects(x.start("worktree", { consent: shown }), /"touch swapped"/);
  await config(x.root, { devCommand: `${DEV} --swapped`, setupCommand: "touch setup-ran" });
  await assert.rejects(x.start("worktree", { consent: shown }), /--swapped/);
  await assert.rejects(readFile(path.join(x.state, "consent.json")), { code: "ENOENT" });
  assert.equal((await run("git", ["worktree", "list"], { cwd: x.root })).stdout.trim().split("\n").length, 1);
});

test("a typed command wins until the config changes, and old consent files still work", async (t) => {
  const x = await project(t);
  await config(x.root, { devCommand: `${DEV} a` });
  await mkdir(x.state, { recursive: true });
  await writeFile(path.join(x.state, "consent.json"), JSON.stringify({ [x.root]: `${DEV} a` }));
  assert.equal((await x.info()).needsConsent, false);
  await x.start("inplace"); await x.stop();
  await x.start("inplace", { devCommand: `${DEV} typed`, consent: true });
  assert.equal((await x.info()).devCommand, `${DEV} typed`);
  await x.stop();
  await config(x.root, { devCommand: `${DEV} b` });
  assert.equal((await x.info()).devCommand, `${DEV} b`);
});

test("a setup command typed by the user overrides the config and can be cleared", async (t) => {
  const x = await project(t);
  await config(x.root, { devCommand: DEV, setupCommand: "exit 1" });
  const info = await x.start("worktree", { setupCommand: "", consent: { devCommand: DEV, setupCommand: null } });
  assert.equal(await ran(info), false); await x.stop();
  assert.ok(await ran(await x.start("worktree", { setupCommand: "touch setup-ran", consent: { devCommand: DEV, setupCommand: "touch setup-ran" } })));
});

test("a config with a mistake is reported and none of it is used", async (t) => {
  const x = await project(t);
  await config(x.root, { devCommand: DEV, envFiles: [".env"] });
  const info = await x.info();
  assert.equal(info.devCommand, null); assert.match(info.configError, /envFiles/);
});

test("a command typed on screen replaces --command, and is consented to like any other", async (t) => {
  const x = await project(t);
  const c = await Companion.open(x.root, x.state, () => {}, `${DEV} given`);
  t.after(() => c.close());
  const info = () => c.call("project.info");
  assert.equal((await info()).devCommand, `${DEV} given`);
  assert.equal((await info()).needsConsent, false, "--command was typed by the user");
  // Being trusted for --command does not extend to something else.
  await assert.rejects(c.call("workspace.start", { mode: "inplace", devCommand: `${DEV} typed` }), /typed/);
  await c.call("workspace.start", { mode: "inplace", devCommand: `${DEV} typed`, consent: { devCommand: `${DEV} typed`, setupCommand: null } });
  assert.equal((await info()).devCommand, `${DEV} typed`);
  assert.equal((await info()).needsConsent, false);
});

test("a bare yes cannot run a setup command that only the repository names", async (t) => {
  const x = await project(t);
  await config(x.root, { devCommand: DEV, setupCommand: "touch setup-ran" });
  await assert.rejects(x.start("worktree", { consent: true }), /"touch setup-ran"/);
  await assert.rejects(readFile(path.join(x.state, "consent.json")), { code: "ENOENT" });
  assert.ok(await ran(await x.start("worktree", { consent: { devCommand: DEV, setupCommand: "touch setup-ran" } })));
  await x.stop();
  assert.ok(await ran(await x.start("worktree", { consent: true })), "already agreed to");
  await x.stop();
  // A setup command the caller passes itself was not hidden from anyone.
  assert.ok(await ran(await x.start("worktree", { setupCommand: "touch setup-ran # mine", consent: true })));
});

test("a file both copies were given is not a change, and Keep still works", async (t) => {
  const x = await project(t);
  const info = await x.start("worktree", { devCommand: DEV, consent: true });
  const after = info.workspaces.find((w) => w.id === info.active).path;
  // What `next dev` does to each copy once its server is up.
  for (const dir of [x.root, after]) await writeFile(path.join(dir, "AGENTS.md"), "rules\n");
  assert.deepEqual((await x.c.call("workspace.diff")).files, []);
  assert.equal(await x.c.hasWork(), false);
  await writeFile(path.join(after, "server.mjs"), `${SERVER}// edited\n`);
  assert.deepEqual(await x.c.call("workspace.keep"), { ok: true, files: ["server.mjs"] });
  assert.match(await readFile(path.join(x.root, "server.mjs"), "utf8"), /edited/);
  await x.stop();
});
