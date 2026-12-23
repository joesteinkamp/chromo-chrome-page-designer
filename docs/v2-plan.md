# Page Designer v2 plan

**Status:** proposal, December 23, 2026. Nothing here is built yet.

## The idea

Page Designer v2 turns the browser tab you already have open into the design tool for your local app. You select, drag and edit as you do today. The coding agent already installed on your computer changes the real code, and the page hot reloads. Zoom out and the tab becomes a canvas showing every page and every variant, live.

Two things set it apart:

- **You stay in the browser.** There is no new app to live in. Gui and T3 Code are both separate apps built around a chat.
- **Variants sit side by side.** Gui flips through variants one at a time. Its README lists "Parallel variations" under "Not yet", and its docs plan a side-by-side grid. The gap is real, but it may not last.

What we will not build: a terminal, a file tree, a code editor or a general chat app. The agent gets a small prompt box attached to the selection and a compact activity list.

## How it feels to use

1. In your project folder, run `npx chromo` (working name). It finds your running dev server, or starts one, and opens it in Chrome.
2. Select a card. Drag its padding, or type "make this feel calmer". The change is written to code and the page updates.
3. Hold a key to see **Before**. Release it to see **After**.
4. Switch to **Canvas**. The tab zooms out to show all your pages.
5. Select the hero and ask for four variants. Four live frames appear beside the original. Edit any of them by hand, then choose **Use this**.
6. Choose **Keep changes**. They land in your own checkout, uncommitted, for you to review.

Copying instructions and MCP keep working on any website, with no companion installed.

## Architecture

```
Chrome tab (your app, or the canvas)
   │  content script: select, drag, edit
   ▼
Extension worker ◄──► Side panel (properties, prompt, activity)
   │  authenticated WebSocket, loopback only
   ▼
Companion (`npx chromo`, runs on your computer)
   ├─ Agents      drives your installed Claude Code, Codex and others
   ├─ Workspaces  Before and After copies, checkpoints, Keep
   ├─ Servers     starts, watches and stops dev servers
   ├─ Source      element → file and line, direct edits
   ├─ Canvas      serves the canvas page
   └─ MCP         the existing tools, now local
```

An extension cannot start programs or read a project folder, so the **companion** is unavoidable. It is a small Node program in this repo, sharing message types with the extension. It must own the project path too, because Chrome's folder picker never reveals one.

## What I tested

I built a throwaway extension and ran it in Chrome 159 on Linux, with small Vite 8 and Next 16 apps.

| Question | Result | What it means |
|---|---|---|
| Can live localhost pages sit on a zoomed canvas? | Yes, including pages that forbid framing, once the extension removes those headers | The canvas can use real pages, not pictures |
| Does hot reload reach every frame? | Yes. One edit updated all four Vite frames | Agent edits appear across the canvas |
| Do clicks land correctly at 25% zoom? | Yes. Frames report their own unscaled coordinates | The current element picker should carry over |
| Can one page show different variants in different frames? | Yes, using a per-frame name. It survived navigation and reload | Side-by-side variants need only one dev server |
| Would Gui's variant switch work here? | No. It uses `localStorage`, which all frames of an app share | We need our own switch |
| Can an extension page host the canvas? | Partly. The server gets login cookies, but page scripts cannot read any cookies | Host the canvas on localhost, where cookies worked fully |
| Can Before and After overlay in one tab? | Yes, a second copy loaded inside the normal tab | The toggle can be instant |
| Can a second copy share `node_modules` by symlink? | No. Next 16 (Turbopack) failed. A hard-linked copy worked | Copy dependencies, never symlink them |
| What do many frames cost? | Chrome's page processes used about 640 MB with 6 tiny pages and 920 MB with 30 | Real apps will cost more, so we need a limit on live frames |

**Not tested:** macOS, large or logged-in production apps, trackpad smoothness, and driving an actual agent.

## The five parts

### 1. Live editing with agents

**Connecting to agents.** Use the Agent Client Protocol (ACP) for Codex and others, as both references do. That gives streaming, approvals and cancel through one interface.

**Claude Code needs separate handling.** Anthropic's docs say third-party products may not offer claude.ai login or plan limits through the Agent SDK without approval. They also say users may sign in to the *unmodified Claude Code program* with their own subscription. The common ACP adapter for Claude is built on the Agent SDK. I recommend running the user's installed `claude` program directly, and confirming with Anthropic before launch.

**Two ways an edit reaches code:**

| Edit | Route |
|---|---|
| Plain text, or one Tailwind class, with an exact source match | The companion writes it directly |
| Everything else: drag, layout, component props, prompts | Sent to the agent with the element, source location and before/after values |

**Making human and agent edits coexist.** Today a manual edit is an inline `!important` style. If the agent then changes the same property, the override hides the result. So each edit moves through *draft → writing → verified*. When hot reload lands, we remove the override and check the real page matches. If it does not, the edit is flagged rather than quietly lost.

Agent work shows as a labeled outline on the element. You can keep editing elsewhere; edits to that same element queue until the agent finishes.

**Undo.** The companion snapshots files before and after each agent turn, outside your Git history. Undo restores only what that turn changed.

### 2. Working on your local project

- `npx chromo` in a folder connects that project. Recent projects can be reopened from the panel while the companion is running.
- It detects the framework, package manager and dev command, and asks before the first run.
- React with Next.js or Vite comes first. Other frameworks still get prompts and visual edits, but less precise source matching.
- **Existing gap:** we read source locations from a React field that React 19 removed. Exact file and line needs React 19's debug stack plus source maps. Everything else depends on this, so it comes first.

### 3. Before and after

**Before is your own checkout. After is a separate Git worktree where all edits happen.** Your files stay untouched until you choose Keep.

- **Start:** the worktree begins from your current state, including uncommitted and new files.
- **Setup:** copy dependencies (a space-saving clone where the disk supports it, otherwise a fresh install), copy ignored `.env` files, and run an optional setup command.
- **Run:** start a second dev server on a free port.
- **Toggle:** both copies stay loaded at the same route and scroll position. A split view uses the same pieces.
- **Keep:** apply the difference to your checkout, uncommitted. If you changed the same lines meanwhile, show the conflict and change nothing.
- **Discard:** remove the worktree after confirming.

**Limits to state plainly in the product:**

- Both copies use the same database and backend unless the project separates them. Before/After compares code, not data.
- Copies on `localhost` share cookies across ports, but not `localStorage`. Some logins will need a second sign-in.
- Fixed ports, OAuth callbacks and Docker setups may block a second copy. Those projects use **in-place mode**: edits go to your checkout, protected by undo, with a screenshot as Before.
- Dev servers write files of their own. Next 16 generated an `AGENTS.md` in my test. Keep must leave these out.

### 4. Canvas

A second mode of the same tab, served by the companion on `localhost`.

- **Finding pages:** read the framework's route files, then add links found on loaded pages and pages you visit. A route like `/blog/[slug]` uses a real example link or asks for one.
- **Frames:** real pages at a fixed device size. Frames do not stretch to full page height by default, because that breaks full-height sections. An "expand" option shows the whole page.
- **Navigation:** Figma's pan, zoom, fit and select shortcuts. Double-click enters a frame to edit it. Escape returns.
- **Performance:** frames near the view are live and the rest are stills. Start with a limit of 12 live frames, then tune it on real projects.
- **Same tools:** the side panel edits whichever frame is selected.

**Changes needed in today's code:**

- Script injection targets every frame in a tab, and token edits always go to the top frame. On the canvas, the top frame is the canvas itself.
- Saved edits are keyed by URL alone, so two variants of one page would overwrite each other. The key must become project + copy + route + variant.
- Selection outlines must counter-scale so they stay visible when zoomed out.

### 5. Variants on the canvas

Select an element, ask for options, and each one appears as a live frame beside the original.

- **Default: one copy, many variants.** The agent writes each variant as its own component file behind a small switch. Each frame tells the switch which to show, so all of them run from one dev server.
- **For big changes: one worktree per variant.** Use this when variants change global styles, tokens or page structure, or when several agents work in parallel. Each needs its own server, so limit it to three at first.
- **Actions:** edit by hand, ask for changes to one, make more like this, combine two, or **Use this**.
- **Use this** keeps the chosen version and removes the other files and the switch. The result is checked for leftovers and can be undone.
- **Shared state:** variants in one copy share login and `localStorage`, so changing a stored setting in one can affect the others.

## Security

The companion can run agents that execute commands, so this is a launch requirement.

- Listen on loopback only, check request origins, and require a pairing token. Websites must never be able to reach it.
- Never expose agent control through the hosted relay. Today's relay accepts any origin, listens on all network interfaces, and treats the user ID in the URL as the only credential. That is not enough for running code.
- Treat page content as untrusted when it goes into a prompt.
- Ask before running a project's commands for the first time. Show agent approvals in the panel.
- Remove framing and content security headers only for the connected project's own frames.

## Build order

Each milestone is usable on its own.

| | Milestone | Done when |
|---|---|---|
| **0** | **Foundations:** React 19 source locations, new edit keys, frame-aware messaging | Selecting an element in a Next 16 and a Vite app gives the right file and line |
| **1** | **Live agent:** companion, pairing, Claude Code, prompt on selection, direct text edits, undo. In-place mode | A drag and a prompt both become code and hot reload, with no copy and paste |
| **2** | **Before and after:** worktree, second server, toggle, Keep, Discard | Works on three real projects, including one with uncommitted changes |
| **3** | **Canvas:** route discovery, live frames, stills, editing in a frame | A 20-page app pans smoothly, and an edit in a frame reaches code |
| **4** | **Variants:** switch, side-by-side frames, Use this | Four hero variants, one edited by hand, one kept, no leftover code |
| **5** | **Breadth:** Codex and other agents, a worktree per variant, more frameworks | Two agents work on two variants at once |

Milestone 1 uses in-place mode on purpose. It proves the main loop sooner, and in-place mode is needed permanently as the fallback.

If speed to the headline feature matters most, build 4 before 2. Variants depend on the canvas, not on worktrees. The cost is that early variants are written straight into your checkout.

## Biggest risks

| Risk | Response |
|---|---|
| The second copy will not run on many real projects | Test on your own projects early in milestone 2, and keep in-place mode good |
| Real pages are too heavy for a canvas | Test a large app before building canvas controls. If 12 live frames is too many, use more stills |
| Installing a companion loses non-technical designers | Keep no-install mode, start with `npx`, then consider an installer that Chrome can launch itself |
| Claude subscription rules | Run the unmodified program and get written confirmation |
| Gui ships side-by-side variants first | Keep milestones 1, 3 and 4 narrow |

## Borrowing from the references

- **Gui** (Apache 2.0): React 19 source matching, checkpoints, direct text edits, and the prompts and checks around variants. Copied code must keep its license notices.
- **T3 Code** (MIT): agent process handling, worktree setup and cleanup.

Borrow specific pieces rather than forking either one. Both are large desktop products built around chat.

## Decisions needed

1. **Is Before your own checkout, with edits in a separate copy?** I recommend yes. The alternative edits your checkout directly and freezes a copy as Before. Hot reload then happens in your usual server, but unfinished agent work sits in your files.
2. **Before/After first, or variants first?** I recommend the order above, because Keep and Discard make agent edits safe.
3. **Next.js and Vite with React only at launch?** I recommend yes.
4. **Which projects should we test on?** Two or three real ones, ideally including one with a login.

## Sources

- Gui at `3c892a8`: [README](https://github.com/brijr/gui/blob/3c892a8/README.md), [variations](https://github.com/brijr/gui/blob/3c892a8/docs/variations.md), [architecture](https://github.com/brijr/gui/blob/3c892a8/docs/architecture.md)
- T3 Code at `9f25a242`: [README](https://github.com/pingdotgg/t3code/blob/9f25a242/README.md), [providers](https://github.com/pingdotgg/t3code/blob/9f25a242/docs/internals/03_providers.md)
- Anthropic: [legal and compliance](https://code.claude.com/docs/en/legal-and-compliance), [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview)
