import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, realpath, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { askBrowser, listen } from "../dist/bridge.js";
import { Companion } from "../dist/companion.js";
import { killTree, run } from "../dist/exec.js";
import { lowOnMemory } from "../dist/memory.js";
import { HOST, removeSetup, setup } from "../dist/setup.js";
import { BROWSER_KEYS, currentPath, registryKey, system32 } from "../dist/windows.js";

const win = { skip: process.platform !== "win32" };
const ID = "a".repeat(32);
const temp = async () => realpath(await mkdtemp(path.join(tmpdir(), "chromo-w-")));

function askHost(bat, messages, id = ID) {
  const p = spawn(system32("cmd.exe"), ["/d", "/s", "/c", `""${bat}" chrome-extension://${id}/ --parent-window=0"`], {
    windowsVerbatimArguments: true, windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
  });
  const out = [];
  p.stdout.on("data", (d) => out.push(d));
  for (const m of messages) {
    const b = Buffer.from(JSON.stringify(m)), h = Buffer.alloc(4);
    h.writeUInt32LE(b.length);
    p.stdin.write(Buffer.concat([h, b]));
  }
  p.stdin.end();
  return new Promise((ok, no) => {
    p.on("error", no);
    p.on("close", (code) => {
      let b = Buffer.concat(out);
      const r = [];
      while (b.length >= 4) { const n = b.readUInt32LE(0); r.push(JSON.parse(b.subarray(4, 4 + n))); b = b.subarray(4 + n); }
      ok({ code, r });
    });
  });
}

test("shim in folder with special chars round-trips args and cwd git.cmd is ignored", win, async () => {
  const dir = await temp();
  const binDir = path.join(dir, "a & b (x86)"), cwd = path.join(dir, "project");
  await mkdir(binDir, { recursive: true });
  await mkdir(cwd, { recursive: true });
  await writeFile(path.join(binDir, "echo.mjs"), "console.log(JSON.stringify(process.argv.slice(2)));\n");
  await writeFile(path.join(binDir, "echo.cmd"), '@node "%~dp0echo.mjs" %*\r\n');
  await writeFile(path.join(cwd, "git.cmd"), "@echo PLANTED&exit /b 9\r\n");

  const tricky = ["a b", '{"k":"v"}', "100%PATH%", "a&b", "x\\", "", "!hi^", 'a\\"b', "c:\\d e\\"];
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^path$/i.test(k)) delete env[k];
  env.PATH = `${binDir};${process.env.PATH ?? process.env.Path ?? ""}`;
  const r = await run("echo", tricky, { cwd, env });
  assert.deepEqual(JSON.parse(r.stdout.trim()), tricky);

  const g = await run("git", ["--version"], { cwd });
  assert.match(g.stdout, /git version/i);
});

test("setup registers all keys, launch.bat answers native framing, and removeSetup cleans up", win, async (t) => {
  const dir = await temp(), home = path.join(dir, "state with space");
  t.after(async () => { await removeSetup(home).catch(() => {}); });

  await setup(home, ID);
  for (const b of BROWSER_KEYS) {
    const q = await run(system32("reg.exe"), ["query", registryKey(b, HOST), "/ve"]);
    assert.match(q.stdout, new RegExp(HOST.replace(/\./g, "\\.")));
  }
  const { r } = await askHost(path.join(home, "launch.bat"), [{ cmd: "list" }]);
  assert.match(r[0].data.token, /^[0-9a-f]{64}$/);

  await removeSetup(home);
  for (const b of BROWSER_KEYS) {
    const q = await run(system32("reg.exe"), ["query", registryKey(b, HOST), "/ve"], { ok: [1] });
    assert.equal(q.code, 1);
  }
});

test("bridge listens and answers over a real named pipe and cleans stale .pipe files", win, async () => {
  const dir = await temp();
  const reply = await listen(dir, ({ id, tool }) => { reply({ id, result: `ok:${tool}` }); });
  try {
    assert.equal(await askBrowser(dir, "get_page_info", {}), "ok:get_page_info");
  } finally {
    reply.close();
  }
  const stale = path.join(dir, "mcp-999999.pipe");
  await writeFile(stale, "\\\\.\\pipe\\chromo-mcp-0123456789abcdef0123456789abcdef");
  await assert.rejects(askBrowser(dir, "get_page_info", {}), /not open/i);
  await assert.rejects(access(stale));
});

test("killTree terminates cmd -> node -> node process tree", win, async () => {
  const dir = await temp(), pidFile = path.join(dir, "pids.json");
  const childScript = path.join(dir, "grand.mjs");
  const parentScript = path.join(dir, "mid.mjs");
  await writeFile(childScript, "setInterval(() => {}, 1000);\n");
  await writeFile(parentScript, `import { spawn } from "node:child_process"; import { writeFileSync } from "node:fs"; const c = spawn(process.execPath, [${JSON.stringify(childScript)}], { stdio: "ignore" }); writeFileSync(${JSON.stringify(pidFile)}, JSON.stringify([process.pid, c.pid])); setInterval(() => {}, 1000);\n`);
  const cmd = spawn(system32("cmd.exe"), ["/d", "/s", "/c", `node "${parentScript}"`], { windowsVerbatimArguments: true, windowsHide: true, stdio: "ignore" });
  let pids;
  for (let i = 0; i < 50 && !pids; i++) {
    await new Promise((r) => setTimeout(r, 100));
    pids = await readFile(pidFile, "utf8").then(JSON.parse, () => null);
  }
  assert.ok(pids, "process tree did not start");
  killTree(cmd.pid);
  await new Promise((r) => setTimeout(r, 1000));
  for (const pid of pids) {
    assert.throws(() => process.kill(pid, 0));
  }
});

test("worktree session handles autocrlf, junctions, setupCommand, Keep and Discard", win, async () => {
  const dir = await temp(), repo = path.join(dir, "site"), state = path.join(dir, "state");
  await mkdir(path.join(repo, "packages/pkg"), { recursive: true });
  await mkdir(path.join(repo, "node_modules"), { recursive: true });
  await writeFile(path.join(repo, ".gitignore"), "node_modules\nsetup-ran\n");
  await writeFile(path.join(repo, "packages/pkg/index.js"), "export const ok = true;\n");
  await writeFile(path.join(repo, "server.mjs"), 'import http from "node:http"; http.createServer((_, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end("<h1>hi</h1>"); }).listen(process.env.PORT, "127.0.0.1");\n');
  await writeFile(path.join(repo, "package.json"), JSON.stringify({ name: "site", type: "module", scripts: { dev: "node server.mjs" } }));
  await symlink(path.join(repo, "packages/pkg"), path.join(repo, "node_modules/pkg"), "junction");

  await run("git", ["init"], { cwd: repo });
  await run("git", ["config", "user.name", "Test"], { cwd: repo });
  await run("git", ["config", "user.email", "t@example.com"], { cwd: repo });
  await run("git", ["config", "core.autocrlf", "true"], { cwd: repo });
  await run("git", ["add", "."], { cwd: repo });
  await run("git", ["commit", "-m", "init"], { cwd: repo });

  const c = await Companion.open(repo, state, () => {});
  try {
    const info = await c.call("workspace.start", { mode: "worktree", consent: true, setupCommand: "echo ok> setup-ran" });
    const after = info.workspaces.find((w) => w.kind === "after");
    assert.ok(after?.server?.url);
    assert.match(await (await fetch(after.server.url)).text(), /<h1>hi<\/h1>/);

    assert.ok(await access(path.join(after.path, "setup-ran")).then(() => true, () => false));
    const linkTarget = await realpath(path.join(after.path, "node_modules/pkg"));
    assert.ok(linkTarget.startsWith(after.path), `Expected junction inside ${after.path}, got ${linkTarget}`);

    await writeFile(path.join(after.path, "server.mjs"), 'import http from "node:http"; http.createServer((_, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end("<h1>kept</h1>"); }).listen(process.env.PORT, "127.0.0.1");\n');
    const kept = await c.call("workspace.keep", {});
    assert.equal(kept.ok, true);
    assert.match(await readFile(path.join(repo, "server.mjs"), "utf8"), /kept/);

    await c.call("workspace.discard", {});
    await assert.rejects(access(after.path));
    assert.match(await readFile(path.join(repo, "packages/pkg/index.js"), "utf8"), /ok = true/);
  } finally {
    await c.close();
  }
});

test("lowOnMemory returns boolean and currentPath includes System32", win, async () => {
  assert.equal(typeof (await lowOnMemory()), "boolean");
  assert.match(await currentPath(run), /System32/i);
});
