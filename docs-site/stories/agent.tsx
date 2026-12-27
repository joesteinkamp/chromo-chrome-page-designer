import type { Screens, Story } from "../frame";
import { never, refuse, type Mock } from "../chrome-mock";
import { click, find, get, type } from "../play";
import { agent, agents, alone, ask, brokenServer, connected, helper, idle, manyFiles, manyPatch, project, thread, turn, variants } from "../fixtures/data";
import type { ProjectInfo, Thread, VariantSet } from "../../companion/src/protocol";
import type { AgentTarget } from "../../src/agent/AgentPanel";
import { useCompanion } from "../../src/agent/store";

const TARGET: AgentTarget = { label: "Button", drafts: 0, route: "/", context: async () => undefined };
const view = (target: Partial<AgentTarget> = {}) => async () => {
  const { AgentPanel } = await import("../../src/agent/AgentPanel");
  const Panel = () => <div style={{ height: "100vh" }}><AgentPanel c={useCompanion()} target={{ ...TARGET, ...target }} /></div>;
  return <Panel />;
};
const story = (mock: (m: Mock) => void, play?: Story["play"], target?: Partial<AgentTarget>): Story => ({ mock, render: view(target), play });
/** A project with a session open. */
const open = (o: { p?: ProjectInfo; threads?: Thread[]; variants?: VariantSet[]; more?: (m: Mock) => void } = {}, play?: Story["play"], target?: Partial<AgentTarget>) =>
  story((m) => { connected(m, o.p); m.rpc["chat.threads"] = o.threads ?? []; m.rpc["variants.list"] = o.variants ?? []; o.more?.(m); }, async (m) => { await get(".ag-composer"); await play?.(m); }, target);
const setup = (play?: Story["play"], more?: (m: Mock) => void) => open({ more }, async (m) => { await menu("Manage agents"); await play?.(m); });
/** Pick something from the project's own menu. */
const menu = async (item: string) => { (await get(".ag-bar button")).click(); await click(item); };
const more = async (item: string) => { await click("More"); await click(item); };

export default {
  projects: {
    looking: story((m) => { alone(m); m.app["helper.status"] = never; }),
    first: story((m) => alone(m)),
    copied: story((m) => alone(m), async () => { navigator.clipboard.writeText = async () => {}; await click("Copy prompt"); }),
    prompt: story((m) => alone(m), async () => { await click("See the prompt"); }),
    windows: story((m) => { Object.defineProperty(navigator, "platform", { value: "Win32", configurable: true }); alone(m); }, async () => { await click("See the prompt"); }),
    terminal: story((m) => alone(m), async () => { await click("Do it yourself in a terminal"); }),
    "other-agents": story((m) => alone(m, { helper: helper() }), async () => { await click("Use Page Designer from other agents"); }),
    "wrong-code": story((m) => alone(m, { status: { state: "wrong-code" } })),
    outdated: story((m) => alone(m, { helper: { state: "outdated", projects: [] } })),
    none: story((m) => alone(m, { helper: helper({ projects: [] }) })),
    list: story((m) => alone(m, { helper: helper() })),
    opening: story((m) => { alone(m, { helper: helper({ projects: [{ name: "fernhouse", path: "/projects/fernhouse" }, { name: "studio-site", path: "/projects/studio-site" }] }) }); m.app["helper.start"] = never; }, async () => { await click("Open fernhouse"); }),
    failed: story((m) => { alone(m, { helper: helper({ projects: [{ name: "fernhouse", path: "/projects/fernhouse" }] }) }); m.app["helper.start"] = refuse("fernhouse did not start. Check that Node.js 20 or later is installed."); }, async () => { await click("Open fernhouse"); }),
    switching: open({}, async () => { await menu("Switch project"); }),
    loading: story((m) => { connected(m); m.rpc["project.info"] = never; }),
  },
  start: {
    git: story((m) => connected(m, idle())),
    consent: story((m) => connected(m, idle({ needsConsent: true, envFiles: [".env.local"], leftovers: [".chromo/after-2"] })), async () => { await click("Options"); }),
    "project-config": story((m) => connected(m, idle({ needsConsent: true, devCommand: "PORT={port} npm run dev:store -- --port {port}", setupCommand: "npm run codegen && npm run db:seed -- --fixtures=storefront" }))),
    "config-error": story((m) => connected(m, idle({ configError: 'chromo.config.json has settings that are not allowed: "envFiles". Only devCommand, setupCommand and routes are.' }))),
    running: story((m) => connected(m, idle({ devCommand: "docker compose up" })), async () => { await click("Options"); (await get<HTMLInputElement>('input[value="inplace"]')).click(); await type("Address, if your site is already running", "3000"); }),
    "no-git": story((m) => connected(m, idle({ isGit: false, managed: false }))),
    starting: story((m) => { connected(m, idle()); m.rpc["workspace.start"] = never; }, async () => { await click("Start my site without a prompt"); }),
    failed: story((m) => { connected(m, idle()); m.rpc["workspace.start"] = refuse("npm run dev stopped before the site was ready."); }, async () => { await click("Start my site without a prompt"); }),
  },
  session: {
    empty: open(),
    "other-site": open({}, undefined, { url: "https://example.com/" }),
    menu: open({}, async () => { await click("More"); }),
    options: open({}, async () => { await click("Prompt options"); }),
    drafts: open({}, undefined, { drafts: 3 }),
    typing: open({}, async () => { await type("Prompt", "Make the main button larger on phones"); }),
    diff: open({}, async () => { await more("Show all changes"); }),
    kept: open({ threads: [thread()] }, async () => { await click("Keep"); }),
    conflict: open({ more: (m) => { m.rpc["workspace.keep"] = { ok: false, conflicts: ["src/pages/Home.tsx"] }; } }, async () => { await click("Keep"); }),
    discard: open({}, async () => { await more("Discard and end"); }),
    "before-updating": open({ more: (m) => { m.app["before.info"] = { status: "updating" }; } }),
    "before-missing": open({ more: (m) => { m.app["before.info"] = { status: "missing", error: "This page is new, so there is no Before." }; } }),
    inplace: open({ p: project({ mode: "inplace" }), more: (m) => { m.app["before.info"] = { status: "off" }; } }),
    "server-starting": open({ p: brokenServer("starting") }),
    "server-failed": open({ p: brokenServer("failed") }),
    "no-agents": open({ more: (m) => { m.rpc["agents.list"] = agents.filter((a) => a.state === "not-installed"); } }),
    "looking-for-agents": open({ more: (m) => { m.rpc["agents.list"] = never; } }),
  },
  turns: {
    running: open({ threads: [thread([turn({ status: "running", text: "I found the button in Home.tsx.", files: [], patch: undefined, tools: [{ id: "a", title: "Read src/pages/Home.tsx", status: "done" }, { id: "b", title: "Edit src/pages/Home.tsx", status: "running" }] })])] }),
    permission: open({ threads: [thread([turn({ status: "running", text: "", files: [], patch: undefined })])] }, async (m) => { await m.event({ event: "companion", data: { event: "permission", data: ask } }); }),
    done: open({ threads: [thread()] }),
    "many-files": open({ threads: [thread([turn({ files: manyFiles, patch: manyPatch })])] }),
    failed: open({ threads: [thread([turn({ status: "failed", error: "You reached your usage limit. It resets at 6 PM.", files: [], patch: undefined, text: "", tools: [{ id: "a", title: "Read src/pages/Home.tsx", status: "failed" }] })])] }),
    cancelled: open({ threads: [thread([turn({ status: "cancelled", files: [], patch: undefined, text: "" })])] }),
    undone: open({ threads: [thread([turn({ status: "undone" })])] }),
    "undo-refused": open({ threads: [thread()], more: (m) => { m.rpc["chat.undo"] = { ok: false, conflicts: ["src/pages/Home.tsx"] }; } }, async () => { await click("Undo this change"); }),
    conversations: open({ threads: [thread(), thread([turn({ id: "t2", prompt: "Add prices to the cards" }), turn({ id: "t3", prompt: "Use a pound sign", text: "Prices now start with £." })], { id: "th2", title: "Add prices to the cards" })] }),
    "send-failed": open({}, async () => { await type("Prompt", "Make the button larger"); await click("Send"); }),
  },
  variants: {
    ask: open({}, async () => { await type("Prompt", "Try a bolder hero"); await click("Prompt options"); await click("3"); }),
    working: open({ variants: [variants(["ready", "working", "queued"])] }),
    ready: open({ variants: [variants(["ready", "ready", "ready"])] }),
    "low-memory": open({ variants: [variants(["ready", "working"], { mode: "one-at-a-time", note: "Your computer is low on memory, so these are made one at a time." })] }),
    applied: open({ variants: [variants(["applied", "ready", "ready"], { mode: "one-at-a-time" })] }),
    failed: open({ variants: [variants(["ready", "failed", "ready"])] }),
    tweak: open({ variants: [variants(["ready", "ready", "ready"])] }, async () => { await click("Tweak"); }),
  },
  picker: {
    open: open({}, async () => { (await get(".ag-pick button")).click(); await get(".ag-pop"); }),
    effort: open({ more: (m) => { m.storage.agentChoice = { choice: { agent: "claude", model: "large", effort: "high" }, mode: "acceptEdits" }; } }, async () => { (await get(".ag-pick button")).click(); await get(".ag-pop"); }),
    search: open({}, async () => { (await get(".ag-pick button")).click(); await type("Search agents and models", "fast"); }),
    "needs-setup": open({}, async () => { (await get(".ag-pick button")).click(); (await find("Codex", () => [...document.querySelectorAll<HTMLElement>(".ag-opt")].find((x) => x.innerText.includes("Codex")))).click(); }),
  },
  agents: {
    list: setup(),
    more: setup(async () => { await click("Add more agents"); }),
    "other-agents": setup(async () => { await click("Use Page Designer from other agents"); }),
    installing: setup(async (m) => { await click("Add more agents"); await click("Install"); await m.event({ event: "companion", data: { event: "setup-output", data: { id: "grok", text: "added 214 packages in 6s\n" } } }); await click("Show details"); }, (m) => { m.rpc["agents.setup"] = never; }),
    failed: setup(async () => { await click("Sign in"); await get(".ds-notice--error"); }, (m) => { m.rpc["agents.setup"] = { ok: false, output: "Sign-in was closed." }; }),
    account: setup(async () => { await click("Add more agents"); await click("Add another Claude Code account"); }),
    custom: setup(async () => { await click("Add more agents"); await click("Add a different agent"); await type("Name", "House agent"); await type("Command", "house-agent acp"); }),
    looking: setup(undefined, (m) => { m.rpc["agents.list"] = never; }),
    ready: setup(undefined, (m) => { m.rpc["agents.list"] = [agent("claude", "Claude Code", "ready", { version: "2.1.0", canAddAccount: true }), agent("codex", "Codex", "ready", { version: "0.180.0" })]; }),
  },
} satisfies Screens;
