#!/usr/bin/env node
/**
 * Started by the browser when the extension asks. Answers one request at a
 * time over stdin and stdout, then exits when the browser closes the pipe.
 * Projects run as separate programs, so they outlive this one.
 *
 * It starts only folders the user picked in a system dialog or ran `chromo`
 * in. The extension cannot name a new one.
 */
import { spawn } from "node:child_process";
import { mkdir, open, readFile, realpath } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { listen } from "./bridge.js";
import { run, WINDOWS } from "./exec.js";
import { currentPath, powershell } from "./windows.js";
import { findRunning } from "./running.js";
import { forgetProject, isFolder, listProjects, rememberProject } from "./projects.js";
import { pairingToken } from "./server.js";
import { cleanPath, version } from "./setup.js";

const stateDir = process.env.CHROMO_HOME ?? path.join(homedir(), ".chromo");
if (!/^chrome-extension:\/\/[a-p]{32}\/$/.test(process.argv[2] ?? "")) { console.error("This is started by Page Designer. Run chromo instead."); process.exit(1); }

function reply(m: unknown) {
  const body = Buffer.from(JSON.stringify(m)), head = Buffer.alloc(4);
  head.writeUInt32LE(body.length);
  process.stdout.write(Buffer.concat([head, body]));
}
async function state() {
  const token = await pairingToken(stateDir);
  const [saved, running] = await Promise.all([listProjects(stateDir), findRunning(token)]);
  return { version: await version(), token, projects: saved.map((p) => ({ ...p, running: running.includes(p.path) })) };
}

/** A system dialog. Null when cancelled. */
async function pickFolder(): Promise<string | null> {
  if (process.env.CHROMO_TEST_PICK) return process.env.CHROMO_TEST_PICK;
  if (WINDOWS) {
    const script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $o=New-Object Windows.Forms.Form -Property @{TopMost=$true}; $d=New-Object Windows.Forms.FolderBrowserDialog; $d.Description='Choose your project folder'; if($d.ShowDialog($o) -eq 'OK'){[Console]::Write($d.SelectedPath)}";
    return (await run(powershell(), ["-NoProfile", "-STA", "-Command", script], { show: true })).stdout.trim() || null;
  }
  const tries: Array<[string, string[]]> = process.platform === "darwin"
    ? [["osascript", ["-e", "tell current application to activate", "-e", 'POSIX path of (choose folder with prompt "Choose your project folder")']]]
    : [["zenity", ["--file-selection", "--directory", "--title=Choose your project folder"]], ["kdialog", ["--getexistingdirectory", homedir()]]];
  for (const [cmd, args] of tries) {
    try { return (await run(cmd, args)).stdout.trim() || null; }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") return null; }
  }
  throw new Error("No folder dialog is available. Run chromo once in your project folder to add it.");
}

/** Browsers opened from the Dock do not have the PATH set in shell files. */
async function shellPath(): Promise<string> {
  if (WINDOWS) return currentPath(run);
  const mark = "__chromo__", shell = userInfo().shell || process.env.SHELL || "/bin/sh";
  const out = await new Promise<string>((resolve) => {
    let text = "";
    const p = spawn(shell, ["-ilc", `printf '${mark}%s${mark}' "$PATH"`], { stdio: ["ignore", "pipe", "ignore"], detached: true });
    const t = setTimeout(() => { try { process.kill(-p.pid!, "SIGKILL"); } catch { /* gone */ } resolve(""); }, 4000);
    p.stdout.on("data", (d) => (text += d));
    p.on("error", () => { clearTimeout(t); resolve(""); });
    p.on("close", () => { clearTimeout(t); resolve(text); });
  });
  return cleanPath([out.split(mark)[1] ?? "", process.env.PATH ?? ""].join(":"));
}

async function start(project: string): Promise<void> {
  if (!(await listProjects(stateDir)).some((p) => p.path === project)) throw new Error("Add this project first.");
  if (!(await isFolder(project))) throw new Error("That folder was moved or deleted.");
  if ((await findRunning(await pairingToken(stateDir))).includes(project)) return;
  await mkdir(path.join(stateDir, "logs"), { recursive: true });
  const file = path.join(stateDir, "logs", `${path.basename(project).replace(/[^\w.-]/g, "_")}.log`);
  const log = await open(file, "w", 0o600);
  const env: NodeJS.ProcessEnv = { ...process.env };
  // A copied process.env is case-sensitive, so drop Path before setting PATH.
  for (const k of Object.keys(env)) if (/^path$/i.test(k)) delete env[k];
  env.PATH = await shellPath();
  const child = spawn(process.execPath, [fileURLToPath(new URL("./cli.js", import.meta.url)), project, "--managed"], {
    cwd: project, detached: true, windowsHide: true, stdio: ["ignore", log.fd, log.fd, "ipc"], env,
  });
  await log.close();
  await new Promise<void>((ok, no) => {
    const t = setTimeout(() => no(new Error(`Your project took too long to start. Details are in ${file}`)), 30_000);
    child.once("message", () => { clearTimeout(t); ok(); });
    child.once("error", (e) => { clearTimeout(t); no(e); });
    child.once("exit", async () => { clearTimeout(t); no(new Error((await readFile(file, "utf8").catch(() => "")).trim().slice(-400) || "Your project did not start.")); });
  });
  child.removeAllListeners("exit");
  child.disconnect(); child.unref();
}

let answer: Awaited<ReturnType<typeof listen>> | undefined;

async function handle(m: { cmd?: string; path?: string }): Promise<unknown> {
  switch (m.cmd) {
    case "list": return state();
    case "add": {
      const picked = await pickFolder();
      if (!picked) return { ...(await state()), picked: null };
      const project = await realpath(picked);
      await rememberProject(stateDir, project);
      return { ...(await state()), picked: project };
    }
    // Stays open for as long as Page Designer does.
    case "mcp": answer ??= await listen(stateDir, (ask) => reply({ ask })); return {};
    case "remove": await forgetProject(stateDir, String(m.path)); return state();
    case "start": await start(String(m.path)); return state();
    default: throw new Error("This version of chromo does not know that request. Run setup again.");
  }
}

let buf = Buffer.alloc(0), turn = Promise.resolve();
process.stdin.on("data", (d: Buffer) => {
  buf = Buffer.concat([buf, d]);
  while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
    const n = buf.readUInt32LE(0), text = buf.subarray(4, 4 + n).toString("utf8");
    buf = buf.subarray(4 + n);
    try { const m = JSON.parse(text); if (m.answer) { answer?.(m.answer); continue; } } catch { /* reported below */ }
    turn = turn.then(async () => { try { reply({ ok: true, data: await handle(JSON.parse(text)) }); } catch (e) { reply({ ok: false, error: (e as Error).message }); } });
  }
});
process.stdin.on("end", () => void turn.then(() => process.exit(0)));
