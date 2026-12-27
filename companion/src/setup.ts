/**
 * One-time setup: lets the extension start us, so no terminal is needed later.
 *
 * Chrome only runs programs listed in a small file in the browser's own data
 * folder (found through the registry on Windows), and only for the extension
 * named there. We copy ourselves to the state folder first, because npx may
 * delete its copy at any time.
 */
import { access, chmod, cp, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { run, which, WINDOWS } from "./exec.js";
import { rememberProject } from "./projects.js";
import { BROWSER_KEYS, cleanWindowsPath, launcher, registryKey, system32, type Env } from "./windows.js";

export const HOST = "com.chromo.companion";
const exists = (p: string) => access(p).then(() => true, () => false);
const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
export const version = async (): Promise<string> => JSON.parse(await readFile(path.join(PACKAGE, "package.json"), "utf8")).version;

/** Every Chromium browser keeps the same files in its data folder, whatever its name. */
export async function browserFolders(base = process.platform === "darwin" ? path.join(homedir(), "Library/Application Support") : process.env.XDG_CONFIG_HOME ?? path.join(homedir(), ".config")): Promise<string[]> {
  const dirs = async (d: string) => (await readdir(d, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory()).map((e) => path.join(d, e.name));
  const isBrowser = async (d: string) => (await exists(path.join(d, "Local State"))) && (await exists(path.join(d, "Default", "Preferences")));
  const top = await dirs(base), found: string[] = [];
  for (const d of [...top, ...(await Promise.all(top.map(dirs))).flat()]) if (await isBrowser(d)) found.push(d);
  return found;
}

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
/** The user's own PATH, without the folders npx adds for one run. */
export const cleanPath = (p = process.env.PATH ?? "") => WINDOWS ? cleanWindowsPath(p) : [...new Set(p.split(":"))].filter((d) => path.isAbsolute(d) && !/node_modules|node-gyp-bin|\/_npx\//.test(d)).join(":");

const RETRY_RM = WINDOWS ? { recursive: true, force: true, maxRetries: 10, retryDelay: 200 } : { recursive: true, force: true };

async function renameRetry(from: string, to: string): Promise<void> {
  for (let i = 0; ; i++) {
    try { await rename(from, to); return; }
    catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (!WINDOWS || i >= 4 || !["EPERM", "EBUSY", "EACCES"].includes(code ?? "")) throw e;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
}

/** Write launch.bat, one manifest, and HKCU registry entries for common Chromium browsers. */
export async function setupWindows(
  stateDir: string,
  extension: string,
  nodes: string[],
  exec: (cmd: string, args: string[]) => Promise<unknown> = run,
  env: Env = process.env,
): Promise<{ browsers: string[] }> {
  if (!/^[a-p]{32}$/.test(extension)) throw new Error("Copy the whole setup command from the Agent tab in Page Designer. It includes your extension's id.");
  await mkdir(stateDir, { recursive: true });
  const bat = path.join(stateDir, "launch.bat"), manifest = path.join(stateDir, `${HOST}.json`);
  await writeFile(bat, launcher(nodes, env));
  const old = await readFile(manifest, "utf8").then(JSON.parse, () => null);
  const origins = new Set<string>(Array.isArray(old?.allowed_origins) ? old.allowed_origins : []);
  origins.add(`chrome-extension://${extension}/`);
  await writeFile(manifest, JSON.stringify({ name: HOST, description: "Page Designer companion", path: bat, type: "stdio", allowed_origins: [...origins] }, null, 2));
  for (const b of BROWSER_KEYS) await exec(system32("reg.exe", env), ["add", registryKey(b, HOST), "/ve", "/t", "REG_SZ", "/d", manifest, "/f"]);
  return { browsers: [...BROWSER_KEYS] };
}

export async function setup(stateDir: string, extension: string, folders?: string[], project?: string): Promise<{ browsers: string[] }> {
  if (!/^[a-p]{32}$/.test(extension)) throw new Error("Copy the whole setup command from the Agent tab in Page Designer. It includes your extension's id.");
  const browsers = WINDOWS ? [] : (folders ?? (await browserFolders()));
  if (!WINDOWS && !browsers.length) throw new Error("No Chrome-based browser was found for this user.");

  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  const app = path.join(stateDir, "app"), fresh = `${app}.new`;
  await rm(fresh, RETRY_RM);
  await cp(path.join(PACKAGE, "dist"), path.join(fresh, "dist"), { recursive: true });
  await cp(path.join(PACKAGE, "package.json"), path.join(fresh, "package.json"));
  await cp(path.dirname(fileURLToPath(import.meta.resolve("ws"))), path.join(fresh, "node_modules/ws"), { recursive: true, dereference: true });
  await rm(app, RETRY_RM);
  await renameRetry(fresh, app);

  // Prefer a path that survives a Node update over the exact versioned one.
  const linked = await which("node"), real = await realpath(process.execPath).catch(() => process.execPath);
  const node = linked && (await realpath(linked).catch(() => "")) === real ? linked : process.execPath;

  // Before the browsers can find us, so the panel never sees setup without the project.
  if (project) await rememberProject(stateDir, project);
  if (WINDOWS) {
    // fnm_multishells points at a temporary folder that disappears when the shell closes.
    const nodes = [...(linked && !linked.includes("fnm_multishells") ? [linked] : []), process.execPath];
    return setupWindows(stateDir, extension, nodes);
  }
  const launcherPath = path.join(stateDir, "launch.sh");
  const script = (what: string, js: string) => `#!/bin/sh
# ${what} Made by "chromo setup".
PATH=${quote(cleanPath())}:"$PATH"; export PATH
CHROMO_HOME=${quote(stateDir)}; export CHROMO_HOME
for n in ${quote(node)} "$(command -v node)" /opt/homebrew/bin/node /usr/local/bin/node /usr/bin/node; do
  [ -x "$n" ] && exec "$n" ${quote(path.join(app, "dist", js))} "$@"
done
exit 1
`;
  for (const [file, text] of [[launcherPath, script("Started by the browser for Page Designer.", "host.js")], [path.join(stateDir, "chromo"), script("Started by coding agents, as: chromo mcp.", "cli.js")]]) {
    await writeFile(file, text, { mode: 0o700 });
    await chmod(file, 0o700);
  }

  for (const b of browsers) {
    const dir = path.join(b, "NativeMessagingHosts"), file = path.join(dir, `${HOST}.json`);
    const old = await readFile(file, "utf8").then(JSON.parse, () => null);
    const origins = new Set<string>(Array.isArray(old?.allowed_origins) ? old.allowed_origins : []);
    origins.add(`chrome-extension://${extension}/`);
    await mkdir(dir, { recursive: true });
    await writeFile(file, JSON.stringify({ name: HOST, description: "Page Designer companion", path: launcherPath, type: "stdio", allowed_origins: [...origins] }, null, 2));
  }
  return { browsers };
}

/** Undo setup. Projects, agents and pairing are kept. */
export async function removeSetup(stateDir: string, folders?: string[]): Promise<void> {
  if (WINDOWS) {
    // --browser-dir has no effect on Windows, where browsers read the registry.
    for (const b of BROWSER_KEYS) await run(system32("reg.exe"), ["delete", registryKey(b, HOST), "/f"], { ok: [1] }).catch(() => {});
    await rm(path.join(stateDir, "app"), RETRY_RM);
    for (const f of [`${HOST}.json`, "launch.bat"]) await rm(path.join(stateDir, f), { force: true });
    return;
  }
  for (const b of folders ?? (await browserFolders())) await rm(path.join(b, "NativeMessagingHosts", `${HOST}.json`), { force: true });
  await rm(path.join(stateDir, "app"), { recursive: true, force: true });
  for (const f of ["launch.sh", "chromo"]) await rm(path.join(stateDir, f), { force: true });
}
