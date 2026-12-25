import { isSensitive } from "../dist/agents/types.js";
import { createServer } from "node:http";
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { run, ExecError } from "../dist/exec.js";
import { Companion } from "../dist/companion.js";
import { CommentStore, eventId, explainGitError, BRANCH } from "../dist/comments.js";
import { browserFolders, HOST, setup } from "../dist/setup.js";
import { freePort } from "../dist/servers.js";

/** Removed when the file's tests end, after every companion has closed. */
const temps = [];
after(() => Promise.all(temps.map((d) => rm(d, { recursive: true, force: true }))));
const temp = async () => {
  const d = await realpath(await mkdtemp(path.join(tmpdir(), "chromo-d-")));
  temps.push(d);
  return d;
};
// Only the fakes and system tools, so CLIs installed on this computer are never run.
const SYSTEM = "/usr/bin:/bin";
const until = async (f) => { for (let i = 0; i < 400; i++) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); } throw new Error("timed out"); };
const lines = async (file) => (await readFile(file, "utf8").catch(() => "")).split("\n").filter(Boolean).map((l) => JSON.parse(l));

async function site(t, files = { "index.html": "<h1>Hi</h1>\n", "a.css": "color:red\n" }) {
  const dir = await temp(), root = path.join(dir, "site");
  await mkdir(root);
  for (const [f, body] of Object.entries(files)) await writeFile(path.join(root, f), body);
  for (const a of [["init", "-q"], ["add", "-A"], ["-c", "user.name=T", "-c", "user.email=t@t", "commit", "-qm", "1"]]) await run("git", a, { cwd: root });
  const events = [];
  const c = await Companion.open(root, path.join(dir, "state"), (e) => events.push(e));
  t.after(() => c.close());
  const say = async (agent, prompt, extra = {}) => {
    const r = await c.call("chat.send", { agent, mode: "acceptEdits", prompt, ...extra });
    const turn = await until(() => { const x = events.filter((e) => e.event === "thread").at(-1)?.data.turns.find((k) => k.id === r.turn); return x && x.status !== "running" && x; });
    return { ...r, t: turn };
  };
  return { dir, root, c, events, say, css: (r = root) => readFile(path.join(r, "a.css"), "utf8") };
}

/** Put fake CLIs of these names alone on PATH. */
async function clis(t, names, env = {}) {
  const dir = await temp(), bin = path.join(dir, "bin"), log = path.join(dir, "acp.log"), cliLog = path.join(dir, "cli.log");
  await mkdir(bin);
  for (const name of names) {
    const file = path.join(bin, name);
    await writeFile(file, `#!${process.execPath}\nglobalThis.FAKE_NAME = ${JSON.stringify(name)};\nimport(${JSON.stringify(new URL("./fake-cli.mjs", import.meta.url).href)});\n`);
    await chmod(file, 0o755);
  }
  const before = { ...process.env };
  Object.assign(process.env, { PATH: `${bin}:${SYSTEM}`, FAKE_LOG: log, FAKE_CLI_LOG: cliLog, ...env });
  t.after(() => { for (const k of Object.keys(process.env)) if (!(k in before)) delete process.env[k]; Object.assign(process.env, before); });
  return { log: () => lines(log), calls: () => lines(cliLog) };
}
const info = async (c, id) => (await c.call("agents.list", { refresh: true })).find((a) => a.id === id);

test("Cursor: found, signed in, edits files, and offers one mode", async (t) => {
  const fake = await clis(t, ["cursor-agent"]);
  const x = await site(t);
  const a = await info(x.c, "cursor");
  assert.equal(a.state, "ready"); assert.deepEqual(a.modes, ["acceptEdits"]); assert.deepEqual(a.models.map((m) => m.id), ["m1"]);
  await x.c.call("workspace.start", { mode: "inplace" });
  const { t: turn } = await x.say("cursor", "set color:red to color:blue in a.css");
  assert.equal(turn.status, "done", turn.error); assert.match(await x.css(), /blue/);
  const calls = await fake.calls();
  assert.ok(calls.some((k) => k.args[0] === "status")); assert.ok(calls.some((k) => k.args.join(" ") === "acp"));
});

test("Cursor: signed out is reported", async (t) => {
  await clis(t, ["cursor-agent"], { FAKE_STATUS: "Not logged in" });
  assert.equal((await info((await site(t)).c, "cursor")).state, "needs-sign-in");
});

test("Cursor: `agent` is trusted only when its help says Cursor", async (t) => {
  await clis(t, ["agent"]);
  const x = await site(t);
  assert.equal((await info(x.c, "cursor")).state, "ready");
  process.env.FAKE_HELP = "Grok Build command line";
  assert.equal((await info(x.c, "cursor")).state, "not-installed");
});

test("Grok Build: the mode goes in _meta, and switching it resumes the session", async (t) => {
  const fake = await clis(t, ["grok"]);
  const x = await site(t);
  assert.deepEqual((await info(x.c, "grok")).modes, ["supervised", "acceptEdits", "auto", "full"]);
  await x.c.call("workspace.start", { mode: "inplace" });
  const start = (await fake.log()).length;
  const one = await x.say("grok", "set color:red to color:blue in a.css");
  assert.equal(one.t.status, "done", one.t.error);
  for (const [mode, from, to] of [["auto", "blue", "green"], ["full", "green", "teal"]]) {
    const r = await x.say("grok", `set color:${from} to color:${to} in a.css`, { thread: one.thread, mode });
    assert.equal(r.t.status, "done", r.t.error);
  }
  assert.match(await x.css(), /teal/);
  const sessions = (await fake.log()).slice(start).filter((l) => l.method);
  assert.deepEqual(sessions.map((s) => [s.method, s.meta]), [
    ["session/new", { yoloMode: false, autoMode: false }],
    ["session/load", { yoloMode: false, autoMode: true }],
    ["session/load", { yoloMode: true, autoMode: false }],
  ]);
  assert.ok((await fake.calls()).some((k) => k.args.join(" ") === "agent stdio"));
});

test("Antigravity: old versions are outdated, and 1.5.0 edits over ACP", async (t) => {
  const fake = await clis(t, ["agy"], { FAKE_VERSION_agy: "1.4.9" });
  const x = await site(t);
  const old = await info(x.c, "antigravity");
  assert.equal(old.state, "outdated"); assert.equal(old.minVersion, "1.5.0"); assert.equal(old.updateCommand, "agy update");
  assert.ok(!(await fake.calls()).some((k) => k.args.includes("acp")), "an old version must not be launched");
  process.env.FAKE_VERSION_agy = "1.5.0";
  assert.equal((await info(x.c, "antigravity")).state, "ready");
  await x.c.call("workspace.start", { mode: "inplace" });
  const { t: turn } = await x.say("antigravity", "set color:red to color:blue in a.css");
  assert.equal(turn.status, "done", turn.error); assert.match(await x.css(), /blue/);
  assert.ok((await fake.calls()).some((k) => k.args.join(" ") === "acp --process-per-session"));
});

test("Git errors are explained in plain words", () => {
  const explain = (stderr) => explainGitError(new ExecError("git", 128, "", stderr));
  const cases = [
    ["fatal: Authentication failed for 'https://github.com/a/b.git/'", /not signed in/],
    ["git@github.com: Permission denied (publickey).", /not signed in/],
    ["fatal: could not read Username for 'https://gitlab.example': terminal prompts disabled", /not signed in/],
    ["fatal: unable to access 'https://git.corp/': Could not resolve host: git.corp", /VPN or network/],
    ["ssh: connect to host git.corp port 22: Connection timed out", /VPN or network/],
    ["remote: Permission to a/b.git denied to sam.\nfatal: unable to access: The requested URL returned error: 403", /view this repository but not send/],
    ["remote: error: GH006: Protected branch update failed for refs/heads/chromo/comments.", /refused the push: error: GH006/],
    ["remote: GL-HOOK-ERR: Commit message must reference a ticket.", /refused the push: GL-HOOK-ERR: Commit message/],
  ];
  for (const [stderr, want] of cases) assert.match(explain(stderr), want, stderr);
});

test("a server's pre-receive hook refusing chromo/comments is reported, not retried", async (t) => {
  const dir = await temp(), remote = path.join(dir, "remote.git"), hooks = path.join(remote, "hooks"), count = path.join(dir, "count");
  await run("git", ["init", "-q", "--bare", remote]);
  await mkdir(hooks, { recursive: true });
  await writeFile(path.join(hooks, "pre-receive"), `#!/bin/sh\necho x >> '${count}'\necho 'GL-HOOK-ERR: Branch names must start with feature/.' >&2\nexit 1\n`, { mode: 0o755 });
  await run("git", ["-C", remote, "config", "core.hooksPath", hooks]);
  const store = new CommentStore(remote, path.join(dir, "state"), { name: "T", email: "t@t.t" });
  const event = { kind: "comment", id: eventId(), thread: eventId(), author: "T", at: new Date().toISOString(), text: "Too loud", anchor: { path: "/" } };
  const error = await store.add([event]).then(() => null, (e) => e);
  assert.ok(error, "the push should fail");
  assert.match(explainGitError(error), /refused the push: GL-HOOK-ERR: Branch names/);
  assert.equal((await readFile(count, "utf8")).trim().split("\n").length, 1);
  assert.equal((await run("git", ["-C", remote, "branch", "--list", BRANCH])).stdout, "");
});

test("Linux: browsers are found under XDG_CONFIG_HOME and get a launcher", async (t) => {
  const dir = await temp(), config = path.join(dir, "config"), home = path.join(dir, "home");
  for (const b of ["google-chrome", "BraveSoftware/Brave-Browser"]) {
    await mkdir(path.join(config, b, "Default"), { recursive: true });
    await writeFile(path.join(config, b, "Local State"), "{}"); await writeFile(path.join(config, b, "Default/Preferences"), "{}");
  }
  const platform = Object.getOwnPropertyDescriptor(process, "platform"), xdg = process.env.XDG_CONFIG_HOME;
  t.after(() => { Object.defineProperty(process, "platform", platform); if (xdg === undefined) delete process.env.XDG_CONFIG_HOME; else process.env.XDG_CONFIG_HOME = xdg; });
  Object.defineProperty(process, "platform", { ...platform, value: "linux" });
  process.env.XDG_CONFIG_HOME = config;
  const found = await browserFolders();
  assert.deepEqual(found.map((f) => path.relative(config, f)).sort(), ["BraveSoftware/Brave-Browser", "google-chrome"]);
  await setup(home, "a".repeat(32));
  for (const b of found) {
    const m = JSON.parse(await readFile(path.join(b, "NativeMessagingHosts", `${HOST}.json`), "utf8"));
    assert.equal(m.path, path.join(home, "launch.sh")); assert.equal(m.type, "stdio");
  }
  const launcher = await readFile(path.join(home, "launch.sh"), "utf8");
  assert.match(launcher, /^#!\/bin\/sh\n/); assert.ok(launcher.includes(path.join(home, "app/dist/host.js")));
  await run("/bin/sh", ["-n", path.join(home, "launch.sh")]);
});

// As with a Docker Compose stack: the port is fixed, so a second copy cannot start.
test("fixed port: Before and After is refused, in-place and one-at-a-time variants work", async (t) => {
  await clis(t, ["grok"]);
  const port = await freePort();
  const x = await site(t, {
    "a.css": "color:red\n",
    "server.mjs": `import { createServer } from "node:http";\nimport { readFile } from "node:fs/promises";\ncreateServer(async (q, r) => r.end(await readFile("a.css"))).listen(${port}, "127.0.0.1", () => console.log("http://127.0.0.1:${port}"));\n`,
  });
  const devCommand = `"${process.execPath}" server.mjs`;
  await assert.rejects(x.c.call("workspace.start", { mode: "worktree", devCommand, consent: true }), /second copy of the site could not start/);
  assert.equal((await run("git", ["worktree", "list"], { cwd: x.root })).stdout.trim().split("\n").length, 1);
  const started = await x.c.call("workspace.start", { mode: "inplace", devCommand, consent: true });
  assert.equal(started.mode, "inplace");
  const set = await x.c.call("variants.create", { prompt: "set color:red to color:v$N in a.css", route: "/", mode: "one-at-a-time", runs: [{ agent: "grok" }, { agent: "grok" }], permission: "acceptEdits" });
  const seen = [];
  for (const id of ["v1", "v2"]) {
    await until(() => x.events.some((e) => e.event === "variant-capture" && e.data.variant === id));
    seen.push(await (await fetch(`http://localhost:${port}/`)).text());
    await x.c.call("variants.captured", { set: set.id, variant: id });
  }
  await until(() => x.events.filter((e) => e.event === "variants").at(-1).data[0].variants.every((v) => v.status === "ready"));
  assert.deepEqual(seen, ["color:v1\n", "color:v2\n"]); assert.equal(await x.css(), "color:red\n");
});

// What `docker compose up -d` leaves behind: a running site this project's folder does not lead to.
test("a site that already runs is used by its address, and 0.0.0.0 counts as this computer", async (t) => {
  const port = await freePort();
  const x = await site(t, { "server.mjs": `import { createServer } from "node:http";\ncreateServer((q, r) => r.end("up")).listen(${port}, "0.0.0.0", () => console.log("on http://0.0.0.0:${port}"));\n` });
  const devCommand = `"${process.execPath}" server.mjs`;
  await assert.rejects(x.c.call("workspace.start", { mode: "inplace", devCommand, consent: true, url: `http://localhost:${port}` }), /Nothing answered/);
  const own = await x.c.call("workspace.start", { mode: "inplace", devCommand, consent: true });
  assert.equal(own.workspaces[0].server.url, `http://localhost:${port}`);
  await x.c.call("workspace.discard");
  const running = createServer((_q, r) => { r.statusCode = 401; r.end("sign in"); });
  await new Promise((ok) => running.listen(0, "127.0.0.1", ok)); t.after(() => running.close());
  const url = `http://localhost:${running.address().port}`;
  const info = await x.c.call("workspace.start", { mode: "inplace", devCommand, consent: true, url: `${url}/some/page` });
  assert.equal(info.workspaces[0].server.url, url);
  await x.c.call("workspace.discard");
  // The same site spelled another way, words that are no address, and a site that has since stopped.
  assert.equal((await x.c.call("workspace.start", { mode: "inplace", url: url.replace("localhost", "127.0.0.1") })).workspaces[0].server.url, url, "no command, so nothing to agree to");
  await x.c.call("workspace.discard");
  await assert.rejects(x.c.call("workspace.start", { mode: "inplace", url: "http://my site" }), /such as http/);
  assert.equal((await fetch(url)).status, 401, "the user's own server is left running");
  running.closeAllConnections(); await new Promise((ok) => running.close(ok));
  await assert.rejects(x.c.call("workspace.start", { mode: "inplace", url }), /Nothing answered/);
  assert.equal((await x.c.call("workspace.start", { mode: "inplace", devCommand, consent: true })).workspaces[0].server.url, `http://localhost:${port}`, "clearing the address starts it");
});

test("files that run code are recognized, Compose files included", () => {
  for (const f of ["package.json", "apps/web/vite.config.ts", ".husky/pre-commit", "compose.yaml", "docker-compose.dev.yml", "chromo.config.json", ".env.local"]) assert.ok(isSensitive(f), f);
  for (const f of ["src/app.tsx", "a.css", "docs/compose.md", "src/package.json.ts"]) assert.ok(!isSensitive(f), f);
});
