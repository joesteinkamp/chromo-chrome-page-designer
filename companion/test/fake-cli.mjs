// Stands in for a vendor CLI: its flags here, then the scripted ACP agent.
import { appendFileSync } from "node:fs";
const name = globalThis.FAKE_NAME, args = process.argv.slice(2);
if (process.env.FAKE_CLI_LOG) appendFileSync(process.env.FAKE_CLI_LOG, JSON.stringify({ name, args }) + "\n");
const say = (text) => process.stdout.write(text + "\n");
if (args[0] === "--version") say(`${name} ${process.env[`FAKE_VERSION_${name}`] ?? "2.0.0"}`);
else if (args[0] === "--help") say(process.env.FAKE_HELP ?? "Cursor Agent");
else if (args[0] === "status") say(process.env.FAKE_STATUS ?? "Logged in as someone");
else await import("./fake-agent.mjs");
