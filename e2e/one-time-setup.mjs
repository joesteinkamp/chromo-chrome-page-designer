// After the setup prompt, projects open from the panel: no terminal, no code.
// "prompt" checks the agent adding the project too; without it, the person picks a folder.
import { execFileSync } from "node:child_process"; import { mkdtempSync, writeFileSync, mkdirSync, realpathSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { browser, check, deadline, finish, sleep, until } from "./util.mjs";
deadline(60_000);
const home = realpathSync(mkdtempSync(path.join(tmpdir(), "chromo-1x-"))), dir = path.join(home, "my site"), state = path.join(home, "state"); mkdirSync(dir);
writeFileSync(path.join(dir, "index.html"), "<h1>Hi</h1>");
const git = (...a) => execFileSync("git", ["-C", dir, "-c", "user.name=T", "-c", "user.email=t@example.com", ...a], { encoding: "utf8" });
git("init", "-qb", "main"); git("add", "-A"); git("commit", "-qm", "1");
const b = await browser({ env: { CHROMO_TEST_PICK: dir, CHROMO_TEST_TICK: "150" } });
const id = await b.sw.eval(() => chrome.runtime.id);
await b.sw.eval(async () => { await chrome.windows.create({ url: chrome.runtime.getURL("panel.html"), type: "popup", width: 400, height: 860 }); });
const ui = await b.attach((t) => t.type === "page" && t.url.includes("panel.html"));
const shot = async (n) => { if (!process.env.SHOTS) return; mkdirSync(process.env.SHOTS, { recursive: true }); writeFileSync(`${process.env.SHOTS}/${n}.png`, Buffer.from((await ui.send("Page.captureScreenshot")).data, "base64")); };
await ui.eval(() => {
  window.btn = (t) => [...document.querySelectorAll("button")].find((x) => (x.innerText.trim() === t || x.getAttribute("aria-label") === t) && !x.disabled);
  window.has = async (t, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (document.body.innerText.includes(t)) return true; await new Promise((r) => setTimeout(r, 60)); } return false; };
  window.press = async (t) => { const end = Date.now() + 8000; while (Date.now() < end) { const x = btn(t); if (x) { x.click(); return; } await new Promise((r) => setTimeout(r, 60)); } throw new Error(`no "${t}" in ${document.body.innerText.slice(0, 400)}`); };
  window.menu = async (name, item) => { await press(name); const end = Date.now() + 3000; for (;;) { const x = [...document.querySelectorAll("[role=menuitem]")].find((m) => m.offsetParent && m.innerText.trim().startsWith(item)); if (x) { x.click(); await new Promise((r) => setTimeout(r, 60)); return; } if (Date.now() > end) throw new Error(`no menu item "${item}"`); await new Promise((r) => setTimeout(r, 60)); } };
});
const text = () => ui.eval(() => document.body.innerText.slice(0, 600));
await ui.eval(() => { navigator.clipboard.writeText = async (t) => { window.copied = t; }; return press("Agent"); });
check("the first thing to do is copy a prompt", await ui.eval(() => has("Copy prompt")), await text()); await shot("p1-setup");
await ui.eval(() => press("Copy prompt"));
check("the prompt holds this extension's command, and the panel says it is waiting", await ui.eval(async (id) => (await has("Waiting for your agent")) && copied.includes(`npx -y chromo@latest setup ${id} --project`), id), await text()); await shot("p1-copied");
const cli = fileURLToPath(new URL("../companion/dist/cli.js", import.meta.url));
// Only this test's own browser profile is touched.
const viaPrompt = process.argv[2] === "prompt";
const out = execFileSync("node", [cli, "setup", id, "--browser-dir", b.dir, ...(viaPrompt ? ["--project", dir] : [])], { env: { ...process.env, CHROMO_HOME: state }, encoding: "utf8" });
check("setup says it is done", /^Done\./m.test(out), out);
if (viaPrompt) {
  check("the project opens by itself, ready for a prompt", await ui.eval(() => has("What should change?", 15000)), await text()); await shot("p2-ready");
  await b.close(); try { execFileSync("pkill", ["-f", `${dir} --managed`]); } catch {}
  await sleep(500); rmSync(home, { recursive: true, force: true }); finish();
}
check("the panel moves on by itself", await ui.eval(() => has("Add a project")), await text()); await shot("p2-projects");
await ui.eval(() => press("Add a project"));
check("adding a folder opens it without a pairing code", await ui.eval(() => has("What should change?", 15000)), await text()); await shot("p3-open");
await ui.eval(() => menu("my site", "Switch project")); check("the project is listed as running", await ui.eval(() => has("Running"))); await shot("p4-running");
await ui.eval(() => press("Back")); await ui.eval(() => menu("my site", "Close project"));
check("Close project stops it", await ui.eval(async () => (await has("Add a project")) && !document.body.innerText.includes("Running")), await text());
await ui.eval(() => press("Open my site"));
check("it opens again with one click", await ui.eval(() => has("What should change?", 15000)), await text());
const alive = () => { try { return execFileSync("pgrep", ["-f", `${dir} --managed`], { encoding: "utf8" }).trim().split("\n").length; } catch { return 0; } };
check("only one copy runs", alive() === 1, alive());
const ran = path.join(home, "setup-ran"), setupCommand = `touch "${ran}"`;
writeFileSync(path.join(dir, "chromo.config.json"), JSON.stringify({ setupCommand }));
await ui.eval(() => press("Start my site without a prompt"));
check("a command added while the panel was open is shown, not run", (await ui.eval((c) => has("Confirm that Chromo may run") && has(`To set up the separate copy: ${c}`), setupCommand)) && !existsSync(ran), await text()); await shot("p5-commands");
await ui.eval(() => press("Start my site without a prompt"));
check("a session starts", await ui.eval(() => has("Edit freely", 15000) && has("More", 15000)), await text());
check("and runs once it has been shown", existsSync(ran));
const wt = git("worktree", "list", "--porcelain").match(/worktree (.*)/g).at(-1).slice(9);
writeFileSync(path.join(wt, "index.html"), "<h1>Changed</h1>");
await b.close(); await sleep(3500);
check("it keeps running after the browser quits while changes are not kept", alive() === 1 && existsSync(wt), alive());
writeFileSync(path.join(wt, "index.html"), "<h1>Hi</h1>");
check("it stops by itself once nothing would be lost", await until(async () => alive() === 0, 8000), alive());
if (alive()) execFileSync("pkill", ["-f", `${dir} --managed`]);
rmSync(home, { recursive: true, force: true }); finish();
