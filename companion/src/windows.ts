/** What Windows does differently when starting programs. Pure, so it is tested on any system. */
import { statSync } from "node:fs";
import path from "node:path";

const W = path.win32;
export type Env = Record<string, string | undefined>;

/** Windows ignores case in variable names, but a copied `process.env` does not. */
export function envOf(env: Env, name: string): string | undefined {
  const key = Object.keys(env).sort().find((k) => k.toLowerCase() === name.toLowerCase() && env[k] !== undefined);
  return key && env[key];
}
/** Full paths to system tools, so a file of the same name in a project is never run. */
export const system32 = (tool: string, env: Env = process.env) => W.join(envOf(env, "SystemRoot") ?? "C:\\Windows", "System32", tool);
export const powershell = (env: Env = process.env) => system32("WindowsPowerShell\\v1.0\\powershell.exe", env);

const isFile = (p: string) => { try { return statSync(p).isFile(); } catch { return false; } };
const EXTENSIONS = [".com", ".exe", ".bat", ".cmd"];
const FULL = /^(?:[a-z]:[\\/]|\\\\)/i;

/**
 * Where a command is. Windows itself looks in the current folder first, which
 * here is a project we do not trust, so only full PATH entries count. npm also
 * writes a file with no extension, for Git Bash. Windows cannot run that one.
 */
export function findCommand(cmd: string, env: Env = process.env, exists = isFile): string | null {
  const names = EXTENSIONS.includes(W.extname(cmd).toLowerCase()) ? [cmd] : EXTENSIONS.map((e) => cmd + e);
  if (/[\\/]/.test(cmd)) return FULL.test(cmd) ? names.find(exists) ?? null : null;
  for (const raw of (envOf(env, "PATH") ?? "").split(";")) {
    const dir = raw.trim().replace(/^"|"$/g, "");
    if (!FULL.test(dir)) continue;
    const hit = names.map((n) => W.join(dir, n)).find(exists);
    if (hit) return hit;
  }
  return null;
}

const caret = (s: string) => s.replace(/[()\][%!^"`<>&|;, *?]/g, "^$&");
/** Quoted for the program, then escaped twice: once for our cmd.exe, once for the `%*` inside the .cmd file. */
const word = (a: string) => caret(caret(`"${a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1")}"`));

export interface Launch { file: string; args: string[]; verbatim: boolean; batch: boolean }

/** Only cmd.exe can run .cmd and .bat files, such as the ones npm installs. */
export function launch(cmd: string, args: string[], env: Env = process.env, exists = isFile): Launch {
  const file = findCommand(cmd, env, exists);
  if (!file) throw Object.assign(new Error(`${cmd} was not found on this computer.`), { code: "ENOENT" });
  if (!/\.(cmd|bat)$/i.test(file)) return { file, args, verbatim: false, batch: false };
  if ([file, ...args].some((a) => /[\0\r\n]/.test(a))) throw new Error("Windows cannot pass a line break to this program.");
  return { file: system32("cmd.exe", env), args: ["/d", "/s", "/c", `"${[caret(W.normalize(file)), ...args.map(word)].join(" ")}"`], verbatim: true, batch: true };
}
/** A command the user typed, run the way their own terminal would. */
export const shellLaunch = (command: string, env: Env = process.env): Launch =>
  ({ file: system32("cmd.exe", env), args: ["/d", "/s", "/c", `"${command}"`], verbatim: true, batch: false });

// --- PATH ---

type Run = (cmd: string, args: string[], opts?: { timeout?: number }) => Promise<{ stdout: string }>;
/** PATH as it is now. Ours was fixed when we started, so it misses agents installed since. */
export async function currentPath(run: Run, env: Env = process.env): Promise<string> {
  const script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; foreach($s in 'Machine','User'){[Console]::Write([Environment]::GetEnvironmentVariable('Path',$s)+';')}";
  const saved = await run(powershell(env), ["-NoProfile", "-NonInteractive", "-Command", script], { timeout: 10_000 }).then((r) => r.stdout, () => "");
  const at = (name: string, rest: string) => { const d = envOf(env, name); return d ? W.join(d, rest) : ""; };
  // Where installers put agents. Not all of them add themselves to PATH.
  return cleanWindowsPath([envOf(env, "PATH") ?? "", saved, at("USERPROFILE", ".local\\bin"), at("APPDATA", "npm"), at("LOCALAPPDATA", "agy\\bin")].join(";"));
}
export const cleanWindowsPath = (p: string) => [...new Set(p.split(";").map((d) => d.trim().replace(/^"|"$/g, "")))].filter((d) => FULL.test(d) && !/node_modules|node-gyp-bin|[\\/]_npx[\\/]/i.test(d)).join(";");

// --- Setup ---

/** Edge, and browsers we do not know, also read Chrome's or Chromium's key. */
export const BROWSER_KEYS = ["Google\\Chrome", "Chromium", "Microsoft\\Edge", "BraveSoftware\\Brave-Browser", "Vivaldi"];
export const registryKey = (browser: string, host: string) => `HKCU\\Software\\${browser}\\NativeMessagingHosts\\${host}`;

/** Started by the browser. cmd.exe misreads letters outside ASCII, so paths are written relative to variables. */
export function launcher(nodes: string[], env: Env = process.env): string {
  const portable = (p: string): string | null => {
    let out = p.replace(/%/g, "%%");
    for (const v of ["LOCALAPPDATA", "APPDATA", "USERPROFILE"]) {
      const base = envOf(env, v);
      if (base && p.toLowerCase().startsWith(base.toLowerCase() + "\\")) { out = `%${v}%${p.slice(base.length).replace(/%/g, "%%")}`; break; }
    }
    return /^[\x20-\x7e]+$/.test(out) && !out.includes('"') ? out : null;
  };
  const known = [...new Set(nodes.map(portable).filter((p): p is string => !!p)), "%ProgramFiles%\\nodejs\\node.exe"];
  return [
    "@echo off",
    'rem Started by the browser for Page Designer. Made by "chromo setup".',
    "setlocal DisableDelayedExpansion",
    'for %%I in ("%~dp0.") do set "CHROMO_HOME=%%~fI"',
    'set "NODE="',
    ...known.map((p) => `if not defined NODE if exist "${p}" set "NODE=${p}"`),
    'if not defined NODE for %%N in (node.exe) do set "NODE=%%~$PATH:N"',
    "if not defined NODE exit /b 1",
    // One line, because setup may replace this file while it runs.
    '"%NODE%" "%~dp0app\\dist\\host.js" %* & exit /b',
    "",
  ].join("\r\n");
}
