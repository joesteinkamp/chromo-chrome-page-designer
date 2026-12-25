import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { browserFolders, cleanPath, HOST, removeSetup, setup } from "../dist/setup.js";
import { forgetProject, listProjects, rememberProject } from "../dist/projects.js";

const ID = "a".repeat(32), ID2 = "b".repeat(32);
const temp = async () => realpath(await mkdtemp(path.join(tmpdir(), "chromo-s-")));
/** Talk to the installed copy exactly as a browser does. */
function ask(home, messages, id = ID) {
  const p = spawn(path.join(home, "launch.sh"), [`chrome-extension://${id}/`], { env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME }, stdio: ["pipe", "pipe", "pipe"] });
  const out = []; p.stdout.on("data", (d) => out.push(d));
  for (const m of messages) { const b = Buffer.from(JSON.stringify(m)), h = Buffer.alloc(4); h.writeUInt32LE(b.length); p.stdin.write(Buffer.concat([h, b])); }
  p.stdin.end();
  return new Promise((ok) => p.on("close", (code) => { let b = Buffer.concat(out); const r = []; while (b.length >= 4) { const n = b.readUInt32LE(0); r.push(JSON.parse(b.subarray(4, 4 + n))); b = b.subarray(4 + n); } ok({ code, r }); }));
}

test("setup finds browsers by their files, and installs a copy that answers", async () => {
  const dir = await temp(), home = path.join(dir, "it's home"), base = path.join(dir, "Support");
  for (const b of ["Vendor/Browser", "Edge"]) { await mkdir(path.join(base, b, "Default"), { recursive: true }); await writeFile(path.join(base, b, "Local State"), "{}"); await writeFile(path.join(base, b, "Default/Preferences"), "{}"); }
  await mkdir(path.join(base, "Electron"), { recursive: true }); await writeFile(path.join(base, "Electron/Local State"), "{}");
  const found = await browserFolders(base);
  assert.deepEqual(found.map((f) => path.relative(base, f)).sort(), ["Edge", "Vendor/Browser"]);
  await setup(home, ID, found); await setup(home, ID2, found);
  const m = JSON.parse(await readFile(path.join(found[0], "NativeMessagingHosts", `${HOST}.json`), "utf8"));
  assert.deepEqual(m.allowed_origins, [`chrome-extension://${ID}/`, `chrome-extension://${ID2}/`]);
  const { r } = await ask(home, [{ cmd: "list" }, { cmd: "start", path: dir }, { cmd: "nope" }]);
  assert.match(r[0].data.token, /^[0-9a-f]{64}$/); assert.deepEqual(r[0].data.projects, []);
  assert.match(r[1].error, /Add this project first/); assert.equal(r[2].ok, false);
  assert.equal((await ask(home, [{ cmd: "list" }], "nope")).code, 1);
  await removeSetup(home, found);
  await assert.rejects(access(m.path)); await assert.rejects(access(path.join(found[0], "NativeMessagingHosts", `${HOST}.json`)));
  await assert.rejects(setup(home, "", found), /setup command/);
});

test("projects are remembered newest first and forgotten without touching the folder", async () => {
  const dir = await temp(), a = path.join(dir, "a"), b = path.join(dir, "b"); await mkdir(a);
  await rememberProject(dir, a); await rememberProject(dir, b); await rememberProject(dir, a);
  assert.deepEqual((await listProjects(dir)).map((p) => [p.name, !!p.missing]), [["a", false], ["b", true]]);
  await forgetProject(dir, a); await access(a);
  assert.equal((await listProjects(dir)).length, 1);
});

test("folders npx adds for one run are left out of the saved PATH", () => {
  assert.equal(cleanPath("/x/node_modules/.bin:/home/.npm/_npx/1/bin:/usr/bin:/usr/bin:rel"), "/usr/bin");
});

test("setup can add the project too, and refuses folders that are not one", async () => {
  const dir = await temp(), home = path.join(dir, "state"), browser = path.join(dir, "browser"), site = path.join(dir, "my site"); await mkdir(site);
  const run = (...a) => spawnSync("node", [fileURLToPath(new URL("../dist/cli.js", import.meta.url)), "setup", ID, "--browser-dir", browser, ...a], { env: { ...process.env, CHROMO_HOME: home }, encoding: "utf8" });
  for (const [args, why] of [[["--project", homedir()], /not your whole home/], [["--project", path.join(dir, "nope")], /no folder/], [["--project"], /needs a folder/], [["--wat"], /Unknown option/]]) {
    const r = run(...args); assert.equal(r.status, 1); assert.match(r.stderr, why);
  }
  await assert.rejects(access(home)); // nothing was changed
  const r = run("--project", site); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /^Done\./m);
  assert.deepEqual((await listProjects(home)).map((p) => p.path), [site]);
});
