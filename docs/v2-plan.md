# Page Designer v2 plan

**Status:** proposal, revised December 23, 2026. Nothing here is built yet.

## The idea

Page Designer v2 turns the browser tab you already have open into the design tool for your local app.

- **On the page:** select, drag and edit as you do today. The coding agent already installed on your computer changes the real code, and the page hot reloads.
- **On the canvas:** zoom out to see every page live, beside variants and new designs that are not in code yet. The canvas is a JSON file in your repo that you and your agents both edit.

What sets it apart:

| | Works in your browser | Changes real code | Live variants side by side | Canvas uses your real components |
|---|---|---|---|---|
| **Gui** | No, separate app | Yes | No, one at a time | No, canvas frames are separate HTML files |
| **pen.dev** | No, app or editor extension | Through an agent | No | No, an agent redraws them as design layers |
| **Page Designer v2** | Yes | Yes | Yes | Yes |

What we will not build: a terminal, a file tree, a code editor or a general chat app.

## Decisions made

1. **Before is your own checkout.** All code edits happen in a separate copy until you choose Keep.
2. **Any codebase.** If it runs on localhost, it works. Framework support adds precision and is never required.
3. **Agents work the way T3 Code and Gui do it.** We use the programs already installed and signed in on your computer. Claude Code, Codex, Cursor, Grok Build and Antigravity are all supported from the first agent milestone.
4. **The canvas is our own JSON format,** stored in the codebase, with real design tools.
5. **Comments travel through plain Git,** using the login already on the computer. No app to register, no access tokens, no host API and no new backend.

## How it feels to use

1. In your project folder, run `npx chromo` (working name). It finds your running local site, or starts it, and opens it in Chrome.
2. Pick Claude Code, Codex, Cursor, Grok Build or Antigravity from the menu. No keys and no new login.
3. Select a card and drag its padding, or type "make this feel calmer". The code changes and the page updates.
4. Hold a key to see **Before**. Release it to see **After**.
5. Switch to **Canvas**. Every page is there, live. Ask for four variants of the hero and they appear side by side.
6. Draw a new pricing page next to them using your real buttons and cards. Choose **Build this**, and the agent writes it.
7. Choose **Keep changes**. They land in your checkout, uncommitted, for you to review.
8. Teammates open the deployed app, see the canvas in view-only mode and leave comments. You see them locally and choose **Fix this**.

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
   ├─ Agents      drives your installed CLIs
   ├─ Workspaces  Before and After copies, checkpoints, Keep
   ├─ Servers     starts, watches and stops local servers
   ├─ Canvas      serves the canvas, owns the design file
   ├─ Source      element → code, using adapters where available
   └─ MCP         existing tools plus canvas tools
```

An extension cannot start programs or read a project folder, so the **companion** is unavoidable. It is a small Node program in this repo. Your project does not need to use Node.

## What I tested

I ran a throwaway extension in Chrome 159 on Linux against small Next 16, Vite 8 and plain static sites.

| Question | Result |
|---|---|
| Can live localhost pages sit on a zoomed canvas? | Yes, including pages that forbid framing, once the extension removes those headers |
| Does hot reload reach every frame? | Yes. One edit updated all four Vite frames |
| Do clicks land correctly at 25% zoom? | Yes |
| Can variants show side by side from one server? | Yes, on a plain static page with no framework |
| Can a JSON design contain the codebase's real components? | Yes in Next. A real button worked and kept its state, a server component rendered, and design tokens applied |
| How fast does a design file edit appear? | 127 ms in that small app |
| What if a component cannot render alone? | It can fail by itself without breaking the rest of the design |
| Can an extension page host the canvas? | Partly. Page scripts cannot read cookies there, so the companion should serve the canvas on localhost, where they can |
| Can Before and After overlay in one tab? | Yes |
| Can the canvas open over a strict deployed site? | Yes, with login cookies intact, after removing its framing and content security headers and reloading |
| Can ten people comment at once? | Force pushing one shared file kept 1 of 10 comments. Normal pushes of one file each, with retry, kept all 10 (local Git, not a real host) |
| Can a reviewer comment without downloading the repo? | Yes. Plain Git fetched 292 KB of a 39 MB test repo, read the canvas and pushed a comment (local Git, not a real host) |
| Can the second copy share `node_modules` by symlink? | No, Next 16 failed. A hard-linked copy worked |
| What do many frames cost? | Chrome's page processes used about 640 MB with 6 tiny pages and 920 MB with 30. Real apps will cost more |

**Not tested:** macOS, large or logged-in apps, trackpad smoothness, driving an actual agent, real components outside Next, and comments on a real GitHub or GitLab project.

## The parts

### 1. Agents

We launch the program you already installed, and it uses its own saved sign-in. Page Designer never handles your login.

| Agent | How we launch it | Sign-in, if needed | Copied from |
|---|---|---|---|
| **Claude Code** | Anthropic's client library, pointed at your installed `claude` | `claude auth login` | T3 Code |
| **Codex** | `codex app-server` | `codex login` | T3 Code |
| **Cursor** | `cursor-agent acp` | `cursor-agent login` | Gui |
| **Grok Build** | `grok agent stdio` | `grok login` | Gui |
| **Antigravity** | `agy acp --process-per-session` (1.5.0 or later) | `agy acp --login` | Gui |
| **Anything else** | Any command that speaks the Agent Client Protocol (ACP) | Its own | Both |

**Why Gui's approach for those three.** T3 Code has merged Cursor into Grok Build, runs it through Cursor's SDK, and keeps a separate sign-in for it. It also signs in to Antigravity separately. Gui launches each installed CLI with the login you already have. That also means one shared ACP connection covers all three, plus any custom agent.

**Known traps, already solved in the references:**

- Cursor and Grok can both install a command called `agent`. We use it for Cursor only after checking it belongs to Cursor.
- Antigravity accepts our canvas and page tools only when launched with one process per session.
- Old versions can misread launch commands, so we check the minimum version first and offer the update command.

**Managing agents, copied from T3 Code:**

- **Setup screen:** shows each agent as ready, needs sign-in, outdated or not installed. One button starts the maker's own install or sign-in.
- **One picker:** agents on one side, their models and effort levels on the other, with search and keyboard control.
- **Switch mid-conversation:** the same agent resumes its own session. A different one receives a trimmed copy of the conversation.
- **Honest options:** each agent declares what it supports, and the panel shows only that.
- **Multiple accounts:** add the same agent twice, for example work and personal. This comes after the first release.

**Permissions.** One control offers T3 Code's modes: Supervised, Auto-accept edits, Auto and Full access. Each maps to the agent's own setting, and modes it cannot enforce are hidden. Grok Build takes its mode when a session starts, so changing it resumes the session. Gui found no switchable modes for Cursor, so Cursor's own settings decide what it asks. I suggest starting on Auto-accept edits where available, while T3 Code starts on Full access.

**Same prompt, several agents.** T3 Code can send one prompt to several models, each in its own copy of the project. On our canvas, that becomes Claude, Cursor and Antigravity versions of the same hero, live and side by side.

**Two ways a page edit reaches code:** plain text with one exact match is written directly. Everything else goes to the agent with the element, its likely source and the before/after values.

**Human and agent edits together.** Today a manual edit is an inline `!important` style, which would hide the agent's result. In v2 each edit moves through *draft → writing → verified*. When the page reloads, we remove the override and check that the real page matches. If it does not, the edit is flagged.

**Undo.** The companion snapshots files around each agent turn, outside your Git history.

### 2. Any codebase

| Works everywhere | Better with an adapter |
|---|---|
| Select and edit visually | Exact file and line, instead of the agent searching |
| Prompt an agent, hot reload or auto refresh | Editing component props |
| Before and after | A complete page list from route files |
| Canvas, variants and drawing | Placing live components on the canvas |

Without an adapter, the agent finds the code from the element's text, classes and structure. Pages come from links, the sitemap and where you browse.

We already detect React, Vue and Svelte components. React 19 removed the field we use for source locations, so that adapter needs repair first.

### 3. Before and after

**Before is your checkout. After is a separate Git worktree where all code edits happen.**

- **Start:** After begins from your current state, including uncommitted and new files.
- **Setup:** copy dependencies and ignored `.env` files, or run a setup command you provide.
- **Run:** start a second server on a free port.
- **Toggle:** both copies stay loaded at the same page and scroll position. A split view uses the same pieces.
- **Keep:** apply the changes to your checkout, uncommitted. If you changed the same lines, show the conflict and change nothing.
- **Discard:** remove the copy after confirming.

**Limits:**

- Both copies use the same database unless the project separates them.
- Copies share cookies but not `localStorage`, so some logins will need a second sign-in.
- Fixed ports, login callbacks or Docker can block a second copy. Those projects use **in-place mode**: edits go to your checkout with undo, and Before is a screenshot.
- Servers create files of their own. Keep must leave those out.

### 4. The canvas file

Each canvas is one readable JSON file, such as `design/home.canvas.json`, with images in `design/assets/`. It borrows good ideas from both references:

- **From Gui:** a plain file in the repo, agent tools for changing it, and view position stored elsewhere so panning never creates a Git change.
- **From pen.dev:** a tree of typed objects with stable IDs, auto layout, components with overrides and slots, variables, and notes for agents.

**The main difference:** pen.dev has its own drawing model, and code is translated into it. Ours uses CSS layout and points at your real components and tokens, so there is less to translate when an agent builds it.

```json
{
  "version": 1,
  "name": "Pricing refresh",
  "nodes": [
    { "id": "home", "type": "page", "route": "/", "x": 0, "y": 0, "width": 1440, "height": 900 },
    {
      "id": "pricing", "type": "frame", "name": "New pricing page", "status": "idea",
      "x": 1520, "y": 0, "width": 1440,
      "style": { "display": "flex", "flexDirection": "column", "gap": "var(--space-6)" },
      "context": "Annual billing is the default.",
      "children": [
        { "id": "title", "type": "text", "text": "Simple pricing", "style": { "color": "var(--brand)" } },
        { "id": "buy", "type": "component", "ref": "components/Button#Button", "props": { "label": "Buy" } }
      ]
    }
  ]
}
```

| Object | What it is |
|---|---|
| `page` | A live page of your app |
| `variants` | A set of live variants, linked to the element they came from |
| `component` | A real component from your codebase |
| `frame`, `group`, `section` | Containers. Frames have auto layout |
| `rect`, `ellipse`, `line`, `path`, `image`, `icon`, `text` | Drawing objects |
| `note` | Guidance for people and agents, never built |

**Rules that keep it trustworthy:**

- **Code wins for anything built.** The file is a reference for what does not exist yet, not a second copy of your app. We will not attempt two-way sync.
- **Designs have a status:** idea, building, built. A built design links to its page or component so you can compare them.
- **The file saves straight to your checkout,** because it is design work and not app code. Agents get it through canvas tools, and it is not part of Keep.
- **People and agents edit by object.** Changes to different objects merge. A broken hand edit is reported and never overwrites the last good version.
- **Clean Git diffs:** stable IDs, stable ordering and no view position.

### 5. Design tools

The goal is Figma-level comfort for interface design. Matching all of Figma would swallow the project, so the tools come in tiers:

| Tier | Tools |
|---|---|
| **Core** | Frames, auto layout, shapes, lines, text, images, icons, components. Pan and zoom, multi-select, snapping, align, layers, groups, copy/paste, undo, Figma shortcuts |
| **Advanced** | Pen tool, boolean shapes, masks, design-only components with overrides, responsive previews, import from `.pen`, SVG and Figma |
| **Not planned** | Live multiplayer, plugins, prototyping links, complex vector networks |

**We already have a head start.** The canvas draws with normal web elements, so today's selection, snapping, layers, auto layout, color, type and effects controls can be adapted to it.

**Pulling from the codebase:**

- **Tokens:** colors, spacing, type and shadows come from CSS variables and the styles in use. Pickers show these first, and choosing one saves the token, not its value.
- **Icons and fonts:** the project's own icon set and fonts come first.
- **Components, with an adapter:** the companion adds a temporary preview page to the After copy, which draws the design using your real components. Keep leaves it out. In-place mode uses captured components instead.
- **Components, in any codebase:** pick an element on a live page and save it as a component. It is a snapshot that keeps its link to the original, not a running component.
- **Storybook:** if the project has it, use its examples as the component library.

**Moving between design and code:**

- **Build this:** sends the selected design to the agent as structure, a picture, and the components and tokens it uses. The result appears live beside the design.
- **Bring to canvas:** copies part of a live page into editable layers, so you can explore without touching code.

### 6. Variants

Select a page element or a design, ask for options, and each one appears beside the original.

- **How it works:** the agent writes each version into the page, labeled, with all but the original hidden. Each canvas frame reveals a different one. This needs no framework, one server, and your normal page looks unchanged.
- **Bigger changes:** use a separate copy per variant for global styles or page structure, or when several agents work at once. Limit this to three at first. This is also how one prompt goes to several agents.
- **Actions:** edit by hand, ask for changes to one, combine two, or **Use this**, which keeps one and removes the rest.
- **Quick sketches:** variants can also be canvas designs, so you can explore before writing code.
- **Limit:** variants in one copy share login and saved settings, and hidden versions still load. Elements that use unique IDs or play media need care.

### 7. Canvas behavior

- Live pages use a fixed device size. "Expand" shows the full page.
- Double-click enters a page to edit it, and Escape returns.
- Frames near the view are live and the rest are still images. Start with 12 live frames and tune on real projects.

**Changes needed in today's code:** script injection and token edits assume the app is the top page of the tab, which is not true on the canvas. Saved edits are keyed by URL alone, so two variants of one page would overwrite each other.

### 8. Comments and deployed apps

Most reviewers do not have the repo. They are looking at a deployed version of the app. Designers also rarely have permission to register apps, approve them or create access tokens, so nothing here depends on that.

**Finding the canvas.** The app publishes a small pointer file, `chromo.json`, at its site root:

```json
{
  "chromo": 1,
  "repo": "https://gitlab.com/design/storefront.git",
  "canvas": "design/home.canvas.json",
  "version": "<deployed commit>"
}
```

- **By default only the pointer is public.** The canvas and comments load through Git with the viewer's own access. If you can read the repo, you can see the canvas.
- **A site already behind a company login can deploy the canvas too.** Reviewers then see it with only the extension installed. This is a setting, because anyone who can open the site can read the file.
- The extension checks for the pointer only when someone clicks it, not on every site.
- The first time, it shows which repo the site is linked to and asks before connecting. A site could point anywhere, so the canvas file must also list that site as allowed.
- With no pointer, there is no canvas and no commenting.

**View-only canvas.** It opens over the deployed page in the same tab, so reviewers keep their login. Pages cannot be edited or clicked by accident. Still images are the default, because opening many live pages can affect analytics. Designs that are not built yet appear as saved pictures.

**Saving comments.**

- Comments live on their own branch, `chromo/comments`. The canvas shows them as one more layer.
- Each comment, reply, resolve and delete is its own small file, added with a normal push and never a force push. Nobody can erase anyone else's comment, and the design file and main branch stay free of comment commits.
- The companion creates the branch once with no app code in it, which should avoid most builds and preview deployments. Some hosts may still need the branch excluded.

**Anchoring, from PagePin.** Each pin saves the page path, screen size, deployed version, position and a fingerprint of the element. The same pin can then be found on localhost, staging and production. If the element is gone, the pin is marked as moved and not silently misplaced. Query strings are removed, and screenshots are off by default because production pages can show customer data.

**Two ways to send comments:**

| | Direct | No install |
|---|---|---|
| **Needs** | Extension, companion, and a Git login on the computer | Extension only, and being signed in to GitLab or GitHub in Chrome |
| **How it works** | The companion runs `git` to fetch the canvas and push comments | The extension opens the host's normal "New issue" page, already filled in. The reviewer clicks Create |
| **Permission** | Can push: normally Developer on GitLab, Write on GitHub | Can create issues, which needs less access |
| **Sees others' comments** | Yes, live on the canvas | Only on the issue page |

**Direct:**

- It uses whatever Git login works in the terminal: an SSH key, a saved Git login, or one set up with `glab auth login` or `gh auth login`. Setup finds one, or creates one through the browser (see part 9).
- It downloads only the canvas file and the comments branch, never the app's code.
- It works with any Git host, including self-hosted GitLab, because it is only Git.

**No install:**

- One issue holds all of a reviewer's comments from that visit, in readable form plus the data needed to place the pins. Long sets are copied to the clipboard to paste in, because links have a length limit.
- When a teammate with the companion opens that issue in Chrome, the extension offers to add the comments to the canvas.
- People with no Git account can save a comment file, like PagePin's export, for a teammate to import.

**The real hurdle is installing the companion.** Part 9 covers how to make that easy.

**From comment to code.** Locally, **Fix this** sends the comment, element and page to your agent. When you keep the change, the comment resolves with a link to it. A person always chooses what gets fixed, because comment text goes into an agent's prompt.

**Check at work before building:** whether designers can push to a new branch, whether push rules restrict commit messages, authors or branch names, and whether people may install a small desktop program.

### 9. Setup

One setup screen covers the companion, Git and agents, based on T3 Code's agent setup. T3 Code installs agents with one click but only shows a written hint for `gh` and `glab`. We give Git the same one-click treatment.

**Goal:** a designer who has never opened a terminal goes from clicking the extension to posting a comment without typing a command.

**It asks only for what the person needs:**

| "I want to…" | Sets up |
|---|---|
| **Leave comments** | Companion, Git sign-in |
| **Design and edit** | Companion, project folder, one agent. Git sign-in is optional |

**Leaving comments, step by step:**

1. **Install Page Designer Helper.** One download with a normal installer. Chrome starts it when needed, so there is nothing to keep running. Pairing with the extension is automatic.
2. **Check.** It tries the repo with whatever Git login already exists. If that works, setup is finished.
3. **Sign in.** One button, **Sign in to GitLab** or **Sign in to GitHub**, opens the host's own page in Chrome.
4. **Confirm.** It checks that the person can read the canvas and send comments, then returns to the page with comment mode on.

**What happens behind those steps:**

- **Git comes with the helper.** It uses its own private copy, as GitHub Desktop does, so nobody has to install Git or Apple's developer tools.
- **The right CLI is fetched only when needed.** The pointer file says which host the repo uses, so GitLab users never see GitHub steps. The official `glab` or `gh` download is checked and kept in the helper's own folder, with no admin password.
- **Sign-in is the CLI's own.** `glab auth login --web` opens gitlab.com and can then supply the login to Git. GitLab's docs say recent versions need no app setup. `gh` has its own browser sign-in.
- **Existing setups are left alone.** The helper keeps its Git settings separate and never edits the person's own.
- **Name and email** come from existing Git settings, or are asked once, because some companies reject commits from unknown emails.

**Copied from T3 Code:**

- Each step shows as ready, needs sign-in, outdated or not installed, with one step open at a time.
- Agents install with their maker's own installer, and **Show details** reveals the exact command.
- Sign-in pages open only after a click.
- **Set up all** handles several agents, and **Cancel** stops cleanly.
- If a tool is missing or signed out later, the message where it failed has a **Fix** button that opens that step.

**When something is blocked, say what to do next:**

| Problem | What the person sees |
|---|---|
| Installs are blocked at work | "Comment with a GitLab issue instead", which needs no install |
| Signed in, but cannot push | "You can view but not send comments." A ready-made message to ask a project owner for access, and the issue option |
| Company sign-in or VPN needed | The page to open first, then **Try again** |
| Push rejected by a company rule | The rule in plain words. The comment is kept and can be sent as an issue |

Comments save on the computer first, so a failed setup or push never loses one.

**Cost to plan for:** Mac and Windows installers must be signed, or the computer warns people away. That needs an Apple developer account and a Windows signing certificate.

## Security

The companion runs agents that can execute commands, so this is a launch requirement.

- Listen on loopback only, check request origins, and require a pairing token. Websites must never be able to reach it.
- Never expose agent control through the hosted relay. Today's relay accepts any origin, listens on all network interfaces, and treats the user ID in the URL as the only credential.
- Treat page content and canvas files as untrusted when they go into a prompt.
- Treat comments as untrusted too, and show the Git account that posted each one, not a typed name.
- Check every tool we download against a known fingerprint, and sign our own installers.
- Never read, copy or store Git logins. The companion runs `git` and lets it handle sign-in.
- Never use the browser's GitLab or GitHub session behind the scenes. The reviewer always clicks Create.
- Ask before running a project's commands for the first time.
- Remove framing and content security headers only for the connected project, and only while the canvas is open.

## Build order

Each milestone is usable on its own.

| | Milestone | Done when |
|---|---|---|
| **0** | **Foundations:** new edit keys, frame-aware messaging, React 19 source repair | Selecting an element gives exact source in React 19, and useful search hints in a non-JavaScript app |
| **1** | **Live agents:** companion, pairing, setup screen, picker, switching, undo. Claude Code, Codex, Cursor, Grok Build, Antigravity and custom ACP agents. In-place mode | The same edit works through all five agents, including a mid-conversation switch, with no copy and paste |
| **2** | **Before and after:** second copy, toggle, Keep, Discard | Works on your test projects, including one with a login |
| **3** | **Canvas and its file:** live pages, sections, notes, agent canvas tools | A 20-page app pans smoothly, and you and an agent can edit the file at the same time |
| **4** | **Variants** | Four hero variants, one edited by hand, one kept, no leftover code |
| **5** | **Comments:** pointer file, view-only canvas on deployed apps, comments over plain Git, prefilled issues, signed installer, one-click Git setup, Fix this | A teammate without the repo comments on a deployed app from GitLab and GitHub projects, with and without the companion, and an agent fixes it locally. Someone who has never used Git finishes setup alone |
| **6** | **Core design tools,** codebase components and tokens, Build this, Bring to canvas | You design a new page from real components and the agent builds it |
| **7** | **One prompt to several agents,** a copy per variant, multiple accounts, advanced tools, more adapters | Three agents design the same section side by side |

Milestone 6 is the largest by far. Comments need only the canvas from milestone 3, so they can move ahead of variants. The file format arrives in milestone 3 so that pages and variants never need migrating.

## Biggest risks

| Risk | Response |
|---|---|
| Design tools grow without end | Hold to the core tier. Real components and tokens matter more than vector features |
| The design file and code drift apart | Code wins, status is visible, and there is no two-way sync |
| Real pages are too heavy for a canvas | Test a large app before milestone 3, and use more still images if needed |
| The second copy will not run on some projects | Keep in-place mode good permanently |
| Agent CLIs change often and break connections | Check versions, test each agent against recorded sessions, and keep failures to that one agent |
| Components need app data or login to render | Contain the failure, then offer a captured version |
| Company rules block pushes or installing the companion | Prefilled issues need neither |
| Installing a companion loses non-technical designers | Keep no-install mode, and ship an installer Chrome can launch itself in milestone 5 |

## Borrowing from the references

- **T3 Code** (MIT): Claude Code and Codex connections, one-click install and setup screen and picker, conversation handoff, worktree setup.
- **Gui** (Apache 2.0): Cursor, Grok Build and Antigravity connections, React 19 source matching, checkpoints, canvas file handling, variant prompts.
- **PagePin** (yours): element fingerprints, separate records for replies and deletes, comment file import and export.
- **pen.dev:** ideas from the published format only. No code, and our format is separate.

Copied code must keep its license notices. Borrow specific pieces rather than forking either app.

## Still needed

- Who comments most: teammates who can push, or people who cannot. This decides which route gets the most polish.
- An Apple developer account and a Windows signing certificate, before milestone 5.
- Your work rules on pushes, branch names and installing desktop programs.
- Signed-in accounts for all five agents on the computer used for testing.
- Two or three real projects to test on, named before milestone 2. One should have a login.

## Sources

- T3 Code at `9f25a242`: [Claude](https://github.com/pingdotgg/t3code/blob/9f25a242/docs/user/providers-claude.md), [Codex](https://github.com/pingdotgg/t3code/blob/9f25a242/docs/user/providers-codex.md), [Grok Build and Cursor](https://github.com/pingdotgg/t3code/blob/9f25a242/docs/user/providers-grok.md), [Antigravity](https://github.com/pingdotgg/t3code/blob/9f25a242/docs/user/providers-antigravity.md), [ACP](https://github.com/pingdotgg/t3code/blob/9f25a242/docs/user/providers-acp.md), [handoffs](https://github.com/pingdotgg/t3code/blob/9f25a242/docs/user/portable-handoffs.md), [permission modes](https://github.com/pingdotgg/t3code/blob/9f25a242/docs/user/permission-modes.md)
- Gui at `3c892a8`: [agent launch settings](https://github.com/brijr/gui/blob/3c892a8/src/main/agents.ts), [supported agents](https://github.com/brijr/gui/blob/3c892a8/docs/using-gui.md#supported-agents), [variations](https://github.com/brijr/gui/blob/3c892a8/docs/variations.md), [architecture](https://github.com/brijr/gui/blob/3c892a8/docs/architecture.md)
- pen.dev: [the .pen format](https://docs.pencil.dev/for-developers/the-pen-format), [design and code](https://docs.pencil.dev/design-and-code/design-to-code)
- Setup: [T3 Code's welcome page](https://github.com/pingdotgg/t3code/blob/9f25a242/docs/user/welcome-page.md), [dugite, GitHub Desktop's bundled Git](https://github.com/desktop/dugite), [`glab` sign-in](https://docs.gitlab.com/cli/authentication/) (search summary only).
- GitLab: [creating issues with prefilled links](https://docs.gitlab.com/user/project/issues/create_issues/), [roles](https://docs.gitlab.com/user/permissions). Read through search summaries only. GitHub's prefilled issue links still need checking.
- PagePin at `560ba13`: [README](https://github.com/joesteinkamp/pagepin/blob/560ba13/README.md)
- Anthropic: [legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)
