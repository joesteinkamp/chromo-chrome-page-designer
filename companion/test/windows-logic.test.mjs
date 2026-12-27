import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { claude } from "../dist/agents/claude.js";
import { codex } from "../dist/agents/codex.js";
import { antigravity, cursor, grok, safeEdit } from "../dist/agents/acp.js";
import { isSensitive } from "../dist/agents/types.js";
import { listen } from "../dist/bridge.js";
import { HOST, setupWindows } from "../dist/setup.js";
import { fsPath, relativeHint } from "../dist/sourcemap.js";
import { BROWSER_KEYS, cleanWindowsPath, currentPath, findCommand, launch, launcher, registryKey } from "../dist/windows.js";
import { copyTreeRelinked } from "../dist/workspaces.js";

const temp = async () => realpath(await mkdtemp(path.join(tmpdir(), "chromo-wl-")));
const ID = "a".repeat(32), ID2 = "b".repeat(32);

test("findCommand prefers .exe over .cmd, respects PATH order and ignores cwd/relative/extensionless", () => {
  const files = new Set([
    "C:\\bin\\tool.cmd",
    "C:\\bin\\tool.exe",
    "C:\\second\\only.cmd",
    "C:\\npm\\codex",
    "C:\\npm\\codex.cmd",
    ".\\git.exe",
    "git.exe",
    "rel\\foo.exe",
  ]);
  const exists = (p) => files.has(p);
  const env = { Path: ".;rel;;\"C:\\bin\";C:\\second;C:\\npm" };
  assert.equal(findCommand("tool", env, exists), "C:\\bin\\tool.exe");
  assert.equal(findCommand("only", env, exists), "C:\\second\\only.cmd");
  assert.equal(findCommand("codex", env, exists), "C:\\npm\\codex.cmd");
  assert.equal(findCommand("git", env, exists), null);
  assert.equal(findCommand(".\\git", env, exists), null);
  assert.equal(findCommand("foo", env, exists), null);
});

/** Simulate cmd.exe two-pass caret/quote parsing followed by Windows CommandLineToArgvW. */
function parseCmdLine(cmdLine) {
  const uncaret = (s) => {
    let out = "", inQ = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === "^" && !inQ && i + 1 < s.length) { out += s[++i]; continue; }
      if (ch === '"') inQ = !inQ;
      out += ch;
    }
    return out;
  };
  const pass1 = uncaret(cmdLine.slice(1, -1));
  const pass2 = uncaret(pass1);
  const args = [];
  let i = 0;
  while (i < pass2.length) {
    while (i < pass2.length && pass2[i] === " ") i++;
    if (i >= pass2.length) break;
    let cur = "", inQ = false;
    while (i < pass2.length && (inQ || pass2[i] !== " ")) {
      if (pass2[i] === "\\") {
        let bs = 0;
        while (pass2[i] === "\\") { bs++; i++; }
        if (pass2[i] === '"') {
          cur += "\\".repeat(Math.floor(bs / 2));
          if (bs % 2 === 1) { cur += '"'; i++; }
        } else cur += "\\".repeat(bs);
      } else if (pass2[i] === '"') {
        inQ = !inQ;
        i++;
      } else cur += pass2[i++];
    }
    args.push(cur);
  }
  return args;
}

test("launch passes .exe untouched, escapes .cmd exactly and refuses line breaks or missing binaries", () => {
  const files = new Set(["C:\\n\\codex.cmd", "C:\\n\\claude.exe", "C:\\n\\claude.cmd"]);
  const exists = (p) => files.has(p);
  const env = { SystemRoot: "C:\\Windows", PATH: "C:\\n" };

  assert.deepEqual(launch("claude", ["-p", '{"a":"b"}'], env, exists), {
    file: "C:\\n\\claude.exe",
    args: ["-p", '{"a":"b"}'],
    verbatim: false,
    batch: false,
  });

  const cmd = launch("codex", ["-c", 'u="h&"'], env, exists);
  assert.equal(cmd.file, "C:\\Windows\\System32\\cmd.exe");
  assert.equal(cmd.verbatim, true);
  assert.equal(cmd.batch, true);
  assert.deepEqual(cmd.args.slice(0, 3), ["/d", "/s", "/c"]);
  assert.equal(cmd.args[3], '"C:\\n\\codex.cmd ^^^"-c^^^" ^^^"u=\\^^^"h^^^&\\^^^"^^^""');

  assert.throws(() => launch("codex", ["a\nb"], env, exists), /line break/);
  assert.throws(() => launch("codex", ["a\rb"], env, exists), /line break/);
  assert.throws(() => launch("missing", [], env, exists), (e) => e.code === "ENOENT");
});

test("launch .cmd escaping round-trips tricky arguments and fits Claude's args under 8000 chars", () => {
  const tricky = ["a b", '{"k":"v"}', "100%PATH%", "a&b", "x\\", "", "!hi^", 'a\\"b', "c:\\d e\\"];
  const env = { SystemRoot: "C:\\Windows", PATH: "C:\\npm" };
  const l = launch("tool", tricky, env, (p) => p === "C:\\npm\\tool.cmd");
  const parsed = parseCmdLine(l.args[3]);
  assert.deepEqual(parsed.slice(1), tricky);

  const ask = ["package.json", ".npmrc", "*.config.js", "*.config.ts", "*.config.mjs", "*.config.cjs", "*.config.mts", ".husky/**", ".githooks/**", ".env*", "Makefile", "Dockerfile", "docker-compose*", "compose*.yaml", "compose*.yml", "chromo.config.json"]
    .flatMap((p) => [`Edit(**/${p})`, `Edit(${p})`]);
  const claudeArgs = [
    "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
    "--permission-mode", "acceptEdits", "--permission-prompt-tool", "stdio",
    "--settings", JSON.stringify({ permissions: { ask } }),
    "--mcp-config", JSON.stringify({ mcpServers: { chromo: { type: "http", url: "http://127.0.0.1:43210/mcp", headers: { Authorization: "Bearer ${CHROMO_MCP_TOKEN}" } } } }),
    "--allowedTools", "mcp__chromo",
  ];
  const cl = launch("claude", claudeArgs, env, (p) => p === "C:\\npm\\claude.cmd");
  assert.ok(cl.args[3].length < 8000, `Expected < 8000, got ${cl.args[3].length}`);
});

test("launcher uses CRLF, %~dp0, %% escaping, env-relative paths and omits non-ASCII outside profile", () => {
  const env = { LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local", APPDATA: "C:\\Users\\me\\AppData\\Roaming", USERPROFILE: "C:\\Users\\me" };
  const bat = launcher([
    "C:\\Users\\me\\AppData\\Local\\Programs\\node\\node.exe",
    "C:\\Tools\\100%node\\node.exe",
    "C:\\café\\node.exe",
    "C:\\Users\\me\\AppData\\Local\\café\\node.exe",
  ], env);
  assert.ok(bat.includes("\r\n"));
  assert.ok(!/(?<!\r)\n/.test(bat));
  assert.ok(bat.includes("%~dp0"));
  assert.ok(bat.includes("%LOCALAPPDATA%\\Programs\\node\\node.exe"));
  assert.ok(bat.includes("C:\\Tools\\100%%node\\node.exe"));
  assert.ok(!bat.includes("café"));
  assert.ok(!/^set "PATH=/mi.test(bat));
});

test("setupWindows writes one manifest, merges allowed_origins, registers all browsers and refuses bad ids", async () => {
  const dir = await temp();
  const calls = [];
  const exec = async (cmd, args) => { calls.push([cmd, args]); };
  const env = { SystemRoot: "C:\\Windows", USERPROFILE: "C:\\Users\\me" };

  await assert.rejects(setupWindows(dir, "bad", ["C:\\Program Files\\nodejs\\node.exe"], exec, env), /setup command/);
  assert.equal(calls.length, 0);

  const r = await setupWindows(dir, ID, ["C:\\Program Files\\nodejs\\node.exe"], exec, env);
  assert.deepEqual(r.browsers, BROWSER_KEYS);
  assert.equal(calls.length, BROWSER_KEYS.length);
  const manifest = path.join(dir, `${HOST}.json`);
  for (let i = 0; i < BROWSER_KEYS.length; i++) {
    assert.deepEqual(calls[i], [
      "C:\\Windows\\System32\\reg.exe",
      ["add", registryKey(BROWSER_KEYS[i], HOST), "/ve", "/t", "REG_SZ", "/d", manifest, "/f"],
    ]);
  }
  await setupWindows(dir, ID2, ["C:\\Program Files\\nodejs\\node.exe"], exec, env);
  const m = JSON.parse(await readFile(manifest, "utf8"));
  assert.equal(m.path, path.join(dir, "launch.bat"));
  assert.deepEqual(m.allowed_origins, [`chrome-extension://${ID}/`, `chrome-extension://${ID2}/`]);
});

test("cleanWindowsPath and currentPath deduplicate, add installer dirs and survive PowerShell failure", async () => {
  assert.equal(
    cleanWindowsPath('.;rel;"C:\\a";C:\\a;C:\\x\\node_modules\\.bin;C:\\u\\_npx\\123;C:\\b'),
    "C:\\a;C:\\b",
  );
  const env = { SystemRoot: "C:\\Windows", Path: "C:\\old;rel", USERPROFILE: "C:\\Users\\me", APPDATA: "C:\\Users\\me\\AppData\\Roaming", LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local" };
  const ok = await currentPath(async () => ({ stdout: "C:\\sys;C:\\old" }), env);
  assert.equal(ok, "C:\\old;C:\\sys;C:\\Users\\me\\.local\\bin;C:\\Users\\me\\AppData\\Roaming\\npm;C:\\Users\\me\\AppData\\Local\\agy\\bin");
  const fallback = await currentPath(async () => { throw new Error("boom"); }, env);
  assert.equal(fallback, "C:\\old;C:\\Users\\me\\.local\\bin;C:\\Users\\me\\AppData\\Roaming\\npm;C:\\Users\\me\\AppData\\Local\\agy\\bin");
});

test("bridge listen in Windows mode writes the pipe address into a .pipe file", async () => {
  const dir = await temp(), sock = path.join(dir, "fake-pipe.sock");
  const reply = await listen(dir, () => {}, true, sock);
  try {
    assert.equal(await readFile(path.join(dir, `mcp-${process.pid}.pipe`), "utf8"), sock);
  } finally {
    reply.close();
  }
});

test("copyTreeRelinked remaps internal and workspace links while keeping source isolated", async () => {
  const dir = await temp();
  const srcRoot = path.join(dir, "before"), dstRoot = path.join(dir, "after"), ext = path.join(dir, "outside");
  await mkdir(path.join(srcRoot, "node_modules/real"), { recursive: true });
  await mkdir(path.join(srcRoot, "packages/pkg"), { recursive: true });
  await mkdir(ext, { recursive: true });
  await writeFile(path.join(srcRoot, "node_modules/real/index.js"), "v1");
  await writeFile(path.join(srcRoot, "packages/pkg/index.js"), "pkg");
  await writeFile(path.join(ext, "index.js"), "ext");
  await symlink(path.join(srcRoot, "node_modules/real"), path.join(srcRoot, "node_modules/link-in"));
  await symlink(path.join(srcRoot, "packages/pkg"), path.join(srcRoot, "node_modules/link-pkg"));
  await symlink(ext, path.join(srcRoot, "node_modules/link-ext"));

  await copyTreeRelinked(path.join(srcRoot, "node_modules"), path.join(dstRoot, "node_modules"), srcRoot, dstRoot);
  await mkdir(path.join(dstRoot, "packages/pkg"), { recursive: true });
  await writeFile(path.join(dstRoot, "packages/pkg/index.js"), "after-pkg");

  await writeFile(path.join(dstRoot, "node_modules/real/index.js"), "v2");
  assert.equal(await readFile(path.join(srcRoot, "node_modules/real/index.js"), "utf8"), "v1");
  assert.equal(await readFile(path.join(dstRoot, "node_modules/link-in/index.js"), "utf8"), "v2");
  assert.equal(await readFile(path.join(dstRoot, "node_modules/link-pkg/index.js"), "utf8"), "after-pkg");
  assert.equal(await readFile(path.join(dstRoot, "node_modules/link-ext/index.js"), "utf8"), "ext");
});

test("safeEdit blocks cross-drive paths and isSensitive handles Windows aliases", () => {
  assert.equal(safeEdit(["D:\\x\\a.css"], true), false);
  assert.equal(safeEdit(["src\\app.css"], true), true);
  for (const f of ["Package.json", "package.json.", "package.json::$DATA", "src\\..\\PACKAG~1.JSO"]) {
    assert.equal(isSensitive(f, true), true, f);
  }
  assert.equal(isSensitive("src\\app.css", true), false);
  assert.equal(isSensitive("package.json", false), true);
  assert.equal(isSensitive("Package.json", false), false);
});

test("built-in drivers define install.windows, and fsPath/relativeHint handle Windows paths", () => {
  for (const d of [claude, codex, cursor, grok, antigravity]) {
    assert.ok(Array.isArray(d.install.windows) && d.install.windows.length > 0, d.kind);
  }
  assert.equal(fsPath("/@fs/C:/app/src/main.ts", true), "C:/app/src/main.ts");
  assert.equal(fsPath("/@fs/home/me/app/src/main.ts", false), "/home/me/app/src/main.ts");
  assert.equal(relativeHint("c:\\App\\src\\Hero.tsx", ["C:\\app"], true), "src/Hero.tsx");
  assert.equal(relativeHint("/app/src/Hero.tsx", ["/app"], false), "src/Hero.tsx");
});

test("extension, companion package and agent clientInfo versions agree", async () => {
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version;
  const manifest = JSON.parse(await readFile(new URL("../../public/manifest.json", import.meta.url), "utf8")).version;
  const acp = (await readFile(new URL("../src/agents/acp.ts", import.meta.url), "utf8")).match(/clientInfo\s*=\s*\{[^}]*version:\s*"([^"]+)"/)?.[1];
  const cdx = (await readFile(new URL("../src/agents/codex.ts", import.meta.url), "utf8")).match(/clientInfo\s*=\s*\{[^}]*version:\s*"([^"]+)"/)?.[1];
  assert.equal(manifest, pkg);
  assert.equal(acp, pkg);
  assert.equal(cdx, pkg);
});
