#!/usr/bin/env node
import { realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { Companion } from "./companion.js";
import { runMcp } from "./bridge.js";
import { run, WINDOWS } from "./exec.js";
import { handleMcp } from "./mcp.js";
import { rememberProject } from "./projects.js";
import { LoopbackServer, pairingToken } from "./server.js";
import { removeSetup, setup } from "./setup.js";
import { currentPath } from "./windows.js";

const HELP = `chromo — connect Page Designer to this project

Usage: npx chromo [folder] [options]
       npx chromo setup <extension id>   Let Page Designer start projects by itself.
                                         Copy this command from its Agent tab.
           --project <folder>            Also add this project to its list
       npx chromo setup --remove         Undo that
       npx chromo mcp                    MCP server, for using Page Designer from other agents

  --command "<cmd>"  Command that starts your site. {port} is replaced with a free port.
  --code             Print the pairing code and exit
  -h, --help         Show this help
`;

async function main() {
  const args = process.argv.slice(2);
  const stateDir = process.env.CHROMO_HOME ?? path.join(homedir(), ".chromo");
  if (args[0] === "mcp") return runMcp(stateDir);
  if (args[0] === "setup") return runSetup(stateDir, args.slice(1));
  let folder = ".", command: string | undefined, codeOnly = false, managed = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-h" || a === "--help") { console.log(HELP); return; }
    else if (a === "--code") codeOnly = true;
    else if (a === "--managed") managed = true; // started by the extension
    else if (a === "--command") { command = args[++i]; if (!command) throw new Error("--command needs a value."); }
    else if (a.startsWith("-")) throw new Error(`Unknown option ${a}. Try --help.`);
    else folder = a;
  }
  const token = await pairingToken(stateDir);
  if (codeOnly) { console.log(token); return; }

  const project = await realpath(path.resolve(folder)).catch(() => { throw new Error(`There is no folder at ${folder}.`); });
  if (!(await stat(project)).isDirectory()) throw new Error(`${folder} is not a folder.`);

  let companion!: Companion;
  let paired = false, used = Date.now();
  const server = new LoopbackServer(token, {
    name: path.basename(project), path: project,
    call: (m, p) => { used = Date.now(); return companion.call(m, p); },
    mcp: (m) => handleMcp(m, companion.canvas, () => companion.currentSelection()),
    onPaired: () => { if (!paired) console.log("Connected to Page Designer."); paired = true; },
  });
  if (WINDOWS && !managed) process.env.PATH = await currentPath(run);
  companion = await Companion.open(project, stateDir, (e) => server.broadcast(e), command);
  const port = await server.listen();
  companion.mcp = { url: `http://127.0.0.1:${port}/mcp`, token: server.mcpToken };

  console.log(`Chromo is running for ${project}`);
  if (!managed) console.log(`\nFirst time? Open the Page Designer side panel, choose Connect, and paste this code:\n\n  ${token}\n\nPress Ctrl+C to stop.`);

  await rememberProject(stateDir, project).catch(() => {});

  let stopping = false;
  const stop = async () => {
    if (stopping) process.exit(1);
    stopping = true;
    const { kept } = await companion.close().catch(() => ({ kept: undefined }));
    server.close();
    if (kept) console.log(`\nYou have changes you did not keep. They are still in:\n  ${kept}`);
    process.exit(0);
  };
  companion.onClose = () => setTimeout(() => { if (!stopping) void stop(); }, 100);
  if (managed) {
    companion.managed = true;
    // Nobody can press Ctrl+C, so stop when no work is open. Counted in ticks,
    // because the clock also moves while the computer sleeps.
    let away = 0, quiet = 0, last = used;
    const every = Number(process.env.CHROMO_TEST_TICK) || 30_000;
    setInterval(async () => {
      away = server.connected ? 0 : away + 1;
      quiet = used === last ? quiet + 1 : 0; last = used;
      if ((away >= 10 || (quiet >= 30 && !companion.inSession)) && !stopping && !(await companion.hasWork()) && !stopping) void stop();
    }, every);
    process.send?.("ready");
  }
  process.on("SIGINT", stop); process.on("SIGTERM", stop);
}

async function runSetup(stateDir: string, args: string[]) {
  const at = args.indexOf("--browser-dir"), only = at >= 0 ? [path.resolve(args.splice(at, 2)[1] ?? ".")] : undefined;
  if (args[0] === "--remove") { await removeSetup(stateDir, only); console.log("Removed. Page Designer can no longer start projects by itself."); return; }
  const p = args.indexOf("--project"), folder = p >= 0 ? args.splice(p, 2)[1] : undefined;
  if (p >= 0 && !folder) throw new Error("--project needs a folder.");
  if (args.length > 1) throw new Error(`Unknown option ${args[1]}. Try --help.`);
  let project: string | undefined;
  if (folder) {
    project = await realpath(path.resolve(folder)).catch(() => { throw new Error(`There is no folder at ${folder}.`); });
    if (!(await stat(project)).isDirectory()) throw new Error(`${folder} is not a folder.`);
    if (project === path.parse(project).root || project === (await realpath(homedir()))) throw new Error("Choose the folder that holds your website, not your whole home folder.");
  }
  await setup(stateDir, args[0] ?? "", only, project);
  if (project) console.log(`Added ${project}`);
  console.log("Done. Go back to Page Designer. It continues by itself.");
}

main().catch((e) => { console.error(e.message); process.exit(1); });
