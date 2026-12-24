#!/usr/bin/env node
import { realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { Companion } from "./companion.js";
import { handleMcp } from "./mcp.js";
import { LoopbackServer, pairingToken } from "./server.js";

const HELP = `chromo — connect Page Designer to this project

Usage: npx chromo [folder] [options]

  --command "<cmd>"  Command that starts your site. {port} is replaced with a free port.
  --code             Print the pairing code and exit
  -h, --help         Show this help
`;

async function main() {
  const args = process.argv.slice(2);
  let folder = ".", command: string | undefined, codeOnly = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-h" || a === "--help") { console.log(HELP); return; }
    else if (a === "--code") codeOnly = true;
    else if (a === "--command") { command = args[++i]; if (!command) throw new Error("--command needs a value."); }
    else if (a.startsWith("-")) throw new Error(`Unknown option ${a}. Try --help.`);
    else folder = a;
  }
  const stateDir = process.env.CHROMO_HOME ?? path.join(homedir(), ".chromo");
  const token = await pairingToken(stateDir);
  if (codeOnly) { console.log(token); return; }

  const project = await realpath(path.resolve(folder)).catch(() => { throw new Error(`There is no folder at ${folder}.`); });
  if (!(await stat(project)).isDirectory()) throw new Error(`${folder} is not a folder.`);

  let companion!: Companion;
  let paired = false;
  const server = new LoopbackServer(token, {
    name: path.basename(project), path: project,
    call: (m, p) => companion.call(m, p),
    mcp: (m) => handleMcp(m, companion.canvas, () => companion.currentSelection()),
    onPaired: () => { if (!paired) console.log("Connected to Page Designer."); paired = true; },
  });
  companion = await Companion.open(project, stateDir, (e) => server.broadcast(e), command);
  const port = await server.listen();
  companion.mcp = { url: `http://127.0.0.1:${port}/mcp`, token: server.mcpToken };

  console.log(`Chromo is running for ${project}`);
  console.log(`\nFirst time? Open the Page Designer side panel, choose Connect, and paste this code:\n\n  ${token}\n\nPress Ctrl+C to stop.`);

  let stopping = false;
  const stop = async () => {
    if (stopping) process.exit(1);
    stopping = true;
    const { kept } = await companion.close().catch(() => ({ kept: undefined }));
    server.close();
    if (kept) console.log(`\nYou have changes you did not keep. They are still in:\n  ${kept}`);
    process.exit(0);
  };
  process.on("SIGINT", stop); process.on("SIGTERM", stop);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
