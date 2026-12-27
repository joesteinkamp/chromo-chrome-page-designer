# Page Designer v2 plan

**Status:** Milestones 0–7 are built and merged, `chromo` 0.4.1 is on npm (December 26, 2026), and Windows companion support is prepared for 0.4.2 (pending PR CI and release). This plan was checked against the code, and the gaps found were fixed. The open items need an account, a device or a person:

- **Cursor and Grok Build** need an install and a sign-in. Their drivers are tested only against stand-ins for the real programs.
- **Pushing `chromo/comments` to GitLab.** GitHub is tested for real, including several people sending at once. A server that refuses the push is tested locally.
- **A real company sign-in** such as Okta. Tested with a sample identity provider on another site.
- **How trackpad pan and zoom feel.** Frame times are measured (`e2e/canvas-scale.mjs`).
- **Windows with a live browser.** Chrome starting the helper, the folder dialog, hidden console windows and real agents still need a person on Windows.

**Tested since:** a Next.js 16 + React 19 + Tailwind v4 app end to end (`e2e/next-tailwind.mjs`); Ubuntu 24.04, with the companion's tests, nine browser tests and Btrfs clones; Docker Compose on a fixed port; and the setup prompt (Claude Code) and local MCP (Claude Code and Codex) with the real agents.

**Found by testing and checking, now fixed:**

- Sign-in pages that post themselves (SAML) broke canvas pictures. The canvas now waits to come back to the app, and never draws another site's page in its place.
- A server that prints `0.0.0.0` was not recognized, and a site that was already running outside the project folder could not be used. Options now takes its address.
- Variants never switched to one at a time when memory ran low.
- Codex changed `package.json` and other files that run code without asking. They are now read-only to it until the user allows a change.
- Codex can let its own reviewer agent approve requests, and does so by default for some accounts, which bypassed "Ask first". Requests now always go to the user.
- **Build this** with several versions sent the design without its picture. Every agent now gets it.

**Antigravity has no "Ask first" mode:** 1.6.4 edits workspace files with its own tools without asking, even in its "Ask before edits" mode, and even `package.json`. It still asks before commands. Chromo offers it only "Edit files freely" and "Full access", and flags sensitive files after the turn.

**Changed after building:** the extension now uses `nativeMessaging`, which this plan ruled out, so projects can open from the panel instead of a terminal. `npx chromo setup` installs the helper once.

**Learned while building:** Chrome freezes pages in a collapsed tab group after about two seconds. Managed pages hold a Web Lock to stay awake. Where locks are unavailable (plain `http` on a non-local host), the group opens while a page is read.

## The idea

Page Designer v2 turns Chrome into the design tool for your local and deployed apps—without shipping a desktop installer or weakening site security headers.

- **On the page:** select, drag and edit as you do today. The coding agent already installed on your computer changes the real code, and the page hot reloads.
- **On the canvas:** zoom out to see every page side by side—pulled live from real tabs tucked into a collapsed Chrome Tab Group—alongside variants and lightweight wireframes not in code yet. The canvas is a JSON file in your repo that you and your agents both edit.

What sets it apart:

| | Works in Chrome | Changes real code | Live variants side by side | Real logged-in pages on canvas |
|---|---|---|---|---|
| **Gui** | No, separate app | Yes | No, one at a time | No, canvas frames are separate HTML files |
| **pen.dev** | No, app or editor extension | Through an agent | No | No, an agent redraws them as design layers |
| **Page Designer v2** | Yes (extension + `npx` CLI when editing code) | Yes | Yes | Yes (real Chrome tabs piped to canvas) |

What we will not build: a terminal, a file tree, a code editor, a general chat app, or a desktop installer to sign and maintain.

## Decisions made

1. **Extension + `npx chromo` only—no notarized desktop app.** The Chrome extension works standalone for visual editing, copy-paste export, viewing canvases a site has published (see part 8), and exporting/importing comment files. Local agent editing, worktrees, CLI setup, and direct Git comment pushes run through `npx chromo` in your project folder. No OS installers and no Native Messaging.
2. **Real tabs piped into an extension canvas (Option A).** Live pages stay in real top-level Chrome tabs inside a collapsed Tab Group and pipe serialized DOM/CSSOM snapshots into `chrome-extension://.../canvas.html`. No iframes of target apps, no framing or CSP header stripping, and full cookies, `localStorage`, and SSO intact.
3. **Zoomed-out pages, not live components on the canvas.** We drop live component preview routes, provider reconstruction, and DOM-to-editable-layer conversion. The canvas focuses on real piped pages, variants, lightweight wireframes, CSS tokens, and notes.
4. **Before is your own checkout.** All code edits happen in a separate Git worktree with copy-on-write dependency clones (never hard links) until you choose Keep. In-place mode stays a first-class fallback.
5. **Any codebase.** If it runs in Chrome, it works. Framework adapters only add source-location precision, props editing, and route discovery—they are never required.
6. **All five agents from Milestone 1.** We launch the CLIs already installed on your computer—Claude Code, Codex, Cursor, Grok Build, and Antigravity—plus custom ACP agents, with API-key auth supported as a fallback.
7. **Plain-Git comments + file export/import.** Reviewers with Git + `npx chromo` push to `chromo/comments`. Reviewers without Git export a small `.chromo-comments.json` file that a teammate imports into the extension. No app registration, no host API, and no new backend.

## How it feels to use

1. In your project folder, run `npx chromo` (working name). It finds your running local site, or starts it, and connects to the Chrome extension over loopback WebSocket.
2. Pick Claude Code, Codex, Cursor, Grok Build, or Antigravity from the menu (or install/sign in to one via the setup screen).
3. Select a card and drag its padding, or type "make this feel calmer". The agent edits the real code and the page updates.
4. Hold a key to see **Before** (your checkout) over the page you are working on. Release it to return to **After** (the worktree).
5. Switch to **Canvas**. Pages load inside a collapsed "Chromo" Chrome Tab Group and appear side by side, zoomed out. Double-click a frame to jump into the real tab for interactive flows; switch back and the updated state mirrors onto the canvas.
6. Ask for variants of the hero or sketch a new pricing wireframe next to them using your project's CSS tokens and notes. Choose **Build this**, and the agent writes it.
7. Choose **Keep changes**. They land in your checkout, uncommitted, for you to review.
8. Teammates open the deployed app, see the view-only canvas over real logged-in tabs (extension-only reviewers need the site to publish it), and pin comments. Those with Git + `npx chromo` sync via `chromo/comments`; everyone else exports a `.chromo-comments.json` file for a teammate to import. Locally, you click **Fix this**.

Basic visual editing, copying instructions, existing MCP export, and comment file export/import all work with just the Chrome extension installed.

## Architecture

```
Chrome Tab Group ("Chromo", collapsed)
  Real top-level tabs: Before, After, routes, variants, deployed pages
    │  content script: DOM + CSSOM snapshot (rrweb-snapshot style), debounced diffs
    ▼
Extension worker (chrome.storage.session + chrome.alarms)
    ├──► Canvas tab (chrome-extension://.../canvas.html)
    │      Scaled sandboxed <iframe srcdoc> screens (scripts disabled)
    │      Lightweight sketching, tokens, notes, comment pins
    ├──► Side panel (properties, prompt, diff/activity, setup)
    └──► Authenticated loopback WebSocket (127.0.0.1 only, pairing token)
           ▼
Companion (`npx chromo`, runs on your computer)
   ├─ Agents      drives installed CLIs (T3 Code + Gui ACP) + setup/install
   ├─ Workspaces  Before/After worktrees, CoW node_modules, checkpoints, Keep
   ├─ Servers     starts, watches and stops local servers
   ├─ Canvas      owns design/*.canvas.json with object-level merge
   ├─ Source      element → code, using adapters where available
   └─ Git         fetches canvas / pushes chromo/comments with hardened URLs
```

An extension cannot spawn CLIs or read a project folder, so `npx chromo` is unavoidable for local code edits and direct Git operations. It is a small Node program in this repo, and it **does not** serve an HTTP canvas origin—the canvas lives inside `chrome-extension://`, so it never sees `localhost` app cookies or exposes a browser-reachable web app. Your project does not need to use Node.

## What I tested

Early throwaway tests ran in Chrome 159 on Linux against small Next 16, Vite 8, and plain static sites. Several of those experiments informed this revision—and four approaches were **explicitly superseded** rather than carried forward:

| Early question | Prototype result | Status in this revision |
|---|---|---|
| Live localhost pages in zoomed iframes by stripping framing headers? | Worked on small sites | **Superseded** by Option A (collapsed Tab Group + DOM piping) so no headers are stripped |
| Hot reload across 4 Vite frames? | One edit updated all 4 | **Re-validate** that snapshots refresh from background tabs after an agent turn |
| Clicks land at 25% zoom? | Yes for clicks | **Re-validate** zoom-aware selection and comment pins on snapshots, and drag/resize handles on wireframes |
| Variants as hidden siblings on a static page? | Worked without framework | **Superseded** for stateful frameworks by separate worktrees or wireframe variants |
| JSON design with real Next 16 components (127 ms)? | Worked for a trivial button + server component | **Dropped**—no live component preview routes on the canvas |
| Canvas hosted on localhost to read cookies? | Needed to work around extension-page cookies | **Superseded** by `chrome-extension://` canvas piping from real tabs |
| Before/After overlay in one tab? | Yes visually, with live iframes | **Changed** to a Before snapshot over the real After tab; needs testing on a real logged-in app with a strict security policy |
| Deployed site canvas after stripping framing + CSP headers? | Cookies survived after reload | **Superseded**—real tabs keep auth/SSO intact with zero header stripping |
| 10 concurrent commenters + 292 KB partial fetch (local Git)? | Per-file normal push with retry kept 10/10 | **Needs real GitHub/GitLab test** (hooks, push rules, CI, latency) |
| Second copy sharing `node_modules` by symlink? | Next 16 failed; hard-linked copy worked | **Superseded**—use APFS `cp -cR` / Linux `--reflink=auto` CoW clones (hard links share inodes and can corrupt Before) |
| Memory with 6–30 tiny framed pages? | ~640 MB (6) to ~920 MB (30) | **Re-measure** with 6–8 managed real tabs + cached static snapshots |

**Tested since:** snapshots of a real Next.js app, the collapsed tab group, APFS worktree cloning, three agent CLIs with real edits, a Next.js hot reload, and reflink cloning on Linux. The status at the top lists what is still untested.

## The parts

### 1. Agents

We launch the coding-agent CLIs already installed on your computer via `npx chromo`, reusing their saved sign-ins as T3 Code does and supporting API-key auth as a fallback.

| Agent | How we launch it | Sign-in, if needed | Copied from |
|---|---|---|---|
| **Claude Code** | Anthropic's client library pointed at installed `claude` (or API key fallback) | `claude auth login` or API key | T3 Code |
| **Codex** | `codex app-server` | `codex login` | T3 Code |
| **Cursor** | `cursor-agent acp` | `cursor-agent login` | Gui |
| **Grok Build** | `grok agent stdio` | `grok login` | Gui |
| **Antigravity** | `agy acp --process-per-session` (1.5.0 or later) | `agy acp --login` | Gui |
| **Anything else** | Any command that speaks the Agent Client Protocol (ACP) | Its own | Both |

**Why Gui's approach for Cursor, Grok Build, and Antigravity.** T3 Code merged Cursor into Grok Build via Cursor's SDK with separate sign-ins, and signs in to Antigravity separately. Gui launches each installed CLI directly, so one shared ACP connection covers all three plus custom ACP agents.

**Known traps already solved in the references:**

- Cursor and Grok can both install a command called `agent`. We use it for Cursor only after confirming it belongs to Cursor.
- Antigravity accepts our canvas and page tools only when launched with `--process-per-session`.
- Old CLI versions can misread launch flags, so we check minimum versions first and show the update command.

**Sign-in approach (decided):** follow T3 Code. Launch each vendor's installed, unmodified CLI with the sign-in the user already has, and never read, copy, or store those logins. API keys remain an option.

**Managing agents, copied from T3 Code:**

- **Setup screen:** shows each agent as ready, needs sign-in, outdated, or not installed. One button asks `npx chromo` to run the vendor's official install or sign-in command (with **Show details** revealing the exact command).
- **One picker:** agents on one side, models and effort levels on the other, with search and keyboard control.
- **Switch mid-conversation:** the same agent resumes its own session; a different one receives a trimmed copy of the conversation.
- **Honest options:** each agent declares what it supports, and the panel shows only that.
- **Multiple accounts:** add the same agent twice (e.g., work and personal) after the first release.

**Permissions.** One control exposes Supervised, Auto-accept edits, Auto, and Full access, mapped to each agent's own setting; modes an agent cannot enforce are hidden. Grok Build takes its mode at session start (changing it resumes the session). Cursor delegates approval prompts to its own settings. Default to Auto-accept edits where supported, **except** always require confirmation before modifying or running project scripts, configs, or Git hooks (`package.json`, `vite.config.*`, `.husky`, `.git/hooks`) and before restarting a dev server after config changes.

**Same prompt, several agents.** In Milestone 7, send one prompt to up to three models, each in its own worktree and collapsed tab, piped side by side on the canvas.

**How edits reach code & verify:**

- All edits go through the agent with the element, its likely source location, HTML/CSS context, and before/after values—**no raw string search-and-replace patching** across the repo (which risks corrupting i18n files, tests, or JSX).
- Temporary inline `!important` styles act strictly as preview drafts while you drag. After the agent finishes its turn and HMR settles (or on manual refresh), the extension clears the draft overrides and presents the **actual file diff plus a visual before/after comparison**—rather than brittle exact computed-style equality checks that misfire on Tailwind rounding (`17px` → `16px`), CSS variables, media queries, or state styles.

**Undo.** The companion snapshots touched files around each agent turn outside your Git history (noting that external side effects like DB migrations or `npm install` are not automatically reverted).

### 2. Any codebase

| Works everywhere | Better with an adapter |
|---|---|
| Select, drag, and edit visually | Exact file and line instead of the agent searching |
| Prompt an agent, hot reload or auto refresh | Editing component props |
| Before and after | A complete page list from route files |
| Tab-piped canvas and lightweight wireframes | — |
| Variants: at once with extra servers, or one after another on a single server | — |

Without an adapter, the agent finds code from the element's text, classes, and structure. Pages come from links, the sitemap, and routes you visit.

We already detect React, Vue, and Svelte components. React 19 removed `_debugSource` (needs owner-stack inspection) and Svelte 5 replaced Svelte 4's `$$.ctx`/`$set` internals, so Milestone 0 repairs both. Server Components have no client fiber and fall back to hierarchy/text hints.

### 3. Before and after

**Before is your main checkout (`localhost:<portA>`). After is a separate Git worktree (`localhost:<portB>`).**

- **Start:** `git worktree add` only checks out tracked files, so the companion explicitly snapshots your current uncommitted edits and untracked files into After.
- **Dependencies & env:** clone `node_modules` with **copy-on-write clones**—`cp -cR` on macOS (APFS) and `cp --reflink=auto` on Linux (Btrfs/XFS). They are instant, use zero extra disk space, work with Next 16 (unlike symlinks), and are **100% isolated** so writes in After (`node_modules/.cache`, `.vite`, `prisma generate`, installs) never corrupt Before. On filesystems without reflinks, fall back to offline install (`pnpm install --offline` / `npm ci --prefer-offline`) or a regular copy. Copy ignored `.env` files only with explicit user opt-in, or run a user-supplied setup command.
- **Run:** start the second server on a free port, rewriting obvious port env vars when configured.
- **Toggle:** you work in the real After tab. Holding the key lays a static snapshot of Before over it, at the same route, width, and scroll position; releasing it removes the overlay. Nothing reloads and no tab switches.
  - **How it draws:** the overlay is an extension page in a frame that covers the After tab, so the app's own security headers do not need changing and the app cannot read it. It uses the same serializer as the canvas and shows only content the extension worker sends it.
  - **Keeping it current:** the Before tab stays open in the group and follows After's route. Recapture it when the route or window width changes, or when your checkout changes. Show "Updating Before" until it is ready, never an old route.
  - **Limits:** Before is a static view, so open menus, dialogs, and unsaved form input in After are not repeated in it. **Open Before** switches to the real tab when you need to click around.
  - **On the canvas:** Before and After appear side by side as two screens once Milestone 3 lands. The toggle does not depend on it.
- **Keep:** compute a diff of After excluding server-generated/ignored build artifacts (e.g., `.next`, `next-env.d.ts`, codegen caches), then apply cleanly to your checkout, uncommitted. If you edited the same lines in your IDE meanwhile, show the conflict and change nothing.
- **Discard:** confirm, stop the server cleanly, and remove the worktree.

**Limits & in-place mode:**

- Both copies share the same database unless the project isolates them.
- On `localhost`, cookies are shared across ports while `localStorage` is per-port; apps using rotating refresh tokens or fixed OAuth callbacks (`:3000`) can collide or log out.
- Fixed ports, Docker Compose stacks, or multi-process monorepos can block a second server. Those projects use **in-place mode**: edits go to your checkout with per-turn file-snapshot undo, and Before is a snapshot taken before the agent's first edit, shown with the same hold-to-compare overlay. Pages not captured before that edit have no Before. Keep in-place mode permanently good.

### 4. The canvas file

Each canvas is one readable JSON file, such as `design/home.canvas.json`, with image assets in `design/assets/`.

- **From Gui:** a plain file in the repo, agent tools for changing it, and viewport pan/zoom stored separately so panning never dirties Git.
- **From pen.dev:** a tree of typed objects with stable IDs, auto layout, variables, and notes for agents.

```json
{
  "version": 1,
  "name": "Pricing refresh",
  "allowedOrigins": ["http://localhost:3000", "https://staging.example.com"],
  "nodes": [
    { "id": "home", "type": "page", "route": "/", "x": 0, "y": 0, "width": 1440, "height": 900 },
    {
      "id": "pricing", "type": "frame", "name": "New pricing page", "status": "idea",
      "x": 1520, "y": 0, "width": 1440,
      "style": { "display": "flex", "flexDirection": "column", "gap": "var(--space-6)" },
      "context": "Annual billing is the default.",
      "children": [
        { "id": "title", "type": "text", "text": "Simple pricing", "style": { "color": "var(--brand)" } },
        { "id": "cta", "type": "rect", "name": "Buy button", "style": { "background": "var(--brand)", "borderRadius": "8px" } }
      ]
    }
  ]
}
```

| Object | What it is |
|---|---|
| `page` | A static view of a real Chrome tab (route + captured size + cached snapshot). Scaled, never reflowed |
| `variants` | A group of side-by-side variant screens (separate worktrees, one-at-a-time captures, or wireframe alternatives) |
| `frame`, `group`, `section` | Containers. Frames support CSS auto layout |
| `rect`, `ellipse`, `line`, `path`, `image`, `icon`, `text` | Lightweight sketching objects |
| `note` | Guidance for people and agents, never built |

**Rules that keep it trustworthy:**

- **Code wins for anything built.** No live component nodes, no injected preview routes, and no two-way sync. Wireframes represent ideas not in code yet; once built, a node links to its `route` so you can compare the wireframe next to the live piped tab.
- **Designs have a status:** `idea`, `building`, `built`.
- **Saved straight to your checkout** (outside Keep), edited by both people and agents through the companion's canvas controller.
- **Concurrent edits:** the companion serializes writes and performs object-level AST merging by node ID (not raw line-based Git merges) so editing one node never clobbers another node an agent just updated. Broken hand edits are reported without overwriting the last good state.
- **Clean Git diffs:** stable IDs, deterministic ordering, and no pan/zoom state.

### 5. Lightweight canvas sketching tools

The goal is fast, clear interface sketching right beside real piped pages—not rebuilding Figma.

| Tier | Tools |
|---|---|
| **Core** | Frames, CSS auto layout, basic shapes, lines, text, images, icons, notes. Pan and zoom, multi-select, snapping, align, layers, groups, copy/paste, undo, familiar shortcuts |
| **Advanced (later)** | Pen tool, boolean shapes, masks, reusable design-only groups with overrides, responsive presets, SVG/`.pen` import |
| **Not planned** | Real-time components on canvas, live multiplayer, plugins, prototyping links, complex vector networks |

**Pulling context from the live app (no framework adapters needed):**

- **Tokens & styles:** extract CSS custom properties, colors, spacing, radii, fonts, and active classes straight from the piped tabs' DOM/CSSOM. Pickers list project tokens first and store `var(--token)` references.
- **Static reference snapshots:** save a visual snapshot of any element on a piped tab onto the canvas for quick side-by-side comparison.

**From sketch to code:**

- **Build this:** sends the selected frame's JSON structure, a rendered image of the wireframe, referenced CSS tokens, and attached `note` nodes to the agent. The agent writes the real code, and the new route opens in a managed tab right beside the wireframe.

### 6. Variants

Select a page element, route, or canvas wireframe, ask for options, and see them side by side.

- **Code variants (default, when extra servers can run):** spin up a separate worktree + dev server per variant (up to 3 initially), each loaded in its own tab inside the collapsed Tab Group and piped side by side on the canvas. This isolates global CSS, React/Vue/Svelte state, hooks, analytics, and DOM IDs cleanly—and powers sending one prompt to several agents in Milestone 7.
- **One-server variants (fixed ports, Docker, in-place mode):** make the variants one at a time. The agent writes one, the extension captures it, and the companion saves its changes as a patch and restores the files before starting the next. The static captures then sit side by side like any other variants.
  - Double-clicking a variant applies its patch so you can use it in the real tab. Only one can be applied at a time.
  - If you edit one of the same files meanwhile, stop and ask; never overwrite your edit.
  - This is slower and cannot run several agents at once. Changes outside project files, such as database migrations, are not undone, so skip variants that need them.
- **Server limit:** Before, After, and three variants can mean five servers. Start variant servers only as needed, stop each once it is captured, and restart it on double-click. If the computer runs low on memory, switch to one at a time.
- **Quick sketches:** generate variants directly as canvas wireframe frames before writing any code.
- **Static-only shortcut:** route/query-switched variants inside one server are allowed only on plain static or explicitly isolated pages—**never** hidden duplicate sibling subtrees inside stateful React/Vue/Svelte components.
- **Actions:** inspect, request tweaks on one, combine ideas from two, or **Use this**, which applies the winning variant's diff to your checkout and discards the others.

### 7. Canvas behavior (Option A: collapsed Chrome Tab Group)

- **Canvas origin:** `chrome-extension://.../canvas.html` (requires `"tabGroups"` in `public/manifest.json`; **no** `"declarativeNetRequest"` and **no** `"nativeMessaging"`).
- **Managed tabs:** live pages open as normal top-level tabs inside a single collapsed Chrome Tab Group (`chrome.tabs.group` + `chrome.tabGroups.update({ collapsed: true, title: "Chromo" })`) with `autoDiscardable: false` so Chrome's Memory Saver does not evict active targets.
- **Serialization & piping:** each managed tab's content script runs an `rrweb-snapshot`-style serializer capturing DOM, CSSOM (`CSSStyleSheet.cssRules`, `document.adoptedStyleSheets`), Shadow DOM, form values (masked as described under Security), and inlined/rewritten auth-gated assets (`data:`/`blob:` URLs fetched from inside the tab). `<video>`, WebGL, and closed Shadow DOM fall back to bitmap captures when needed (on deployed apps, a labeled placeholder instead).
- **Static views, never reflowed:** each screen shows the page exactly as its tab laid it out, at the width it was captured. Zooming or resizing a screen on the canvas only scales it; it never triggers responsive breakpoints. To see another width, capture the page from a tab at that width.
- **Refresh when the agent changes code:** when an agent turn finishes and hot reload settles, recapture the affected workspace's pages automatically. If the project has no hot reload, reload the tab first. On-screen pages update first. Pages whose tab was closed are marked **Out of date**, then reopened and recaptured in turn within the tab limit. On deployed apps, pages refresh only when the reviewer asks. Keep the old snapshot visible until the new one is ready, and if the page fails to load, keep it and show the error.
- **Debounced sync (never 60fps):** also capture on initial load, after other hot reloads settle, and when returning from the tab—avoiding message-bus floods across background tabs.
- **Sandboxed preview frames:** each canvas screen renders inside a scaled, sandboxed `<iframe srcdoc>` with scripts disabled. Real pages are **view-only on the canvas**: you can pan, zoom, select an element, inspect its styles, comment on it, or prompt an agent about it. Only wireframes and other sketch objects can be edited there.
- **Selecting maps back to the real tab:** every element in a snapshot carries the ID the serializer gave it in the real tab. Selecting it on the canvas sends the agent the real element's details, not the copy's. If the tab is closed, reopen it first. After a recapture, find the element again by its fingerprint, or clear the selection if it is gone.
- **Double-click to edit or interact:** double-clicking a screen activates its real Chrome tab, with the selected element still selected, so you can drag and edit it, click dropdowns, open modals, fill forms, and test live hover states. Returning to the canvas recaptures the page, including draft edits. Drafts live only in the real tab, so there is nothing to sync back from a snapshot.
- **Lazy tab pool:** keep at most ~6–8 tabs live at once (tunable). Idle or offscreen frames drop back to cached static snapshots and close their tabs to cap RAM and prevent unintended analytics traffic. Never close a tab that has unsaved draft edits.

### 8. Comments and deployed apps

Reviewers look at a deployed app—some have repo push access and `npx chromo`, while many only have the Chrome extension.

**Finding the canvas.** The app publishes a small pointer file, `chromo.json`, at its site root:

```json
{
  "chromo": 1,
  "repo": "https://gitlab.com/design/storefront.git",
  "canvas": "design/home.canvas.json",
  "canvasUrl": "/chromo/home.canvas.json",
  "version": "<deployed commit>"
}
```

- The extension checks for `chromo.json` only when the user clicks it, never on every site.
- Only `https://` and `git@` repo URLs are accepted; `npx chromo` rejects `ext::`, `file://`, and option-injection patterns, passes `--no-recurse-submodules`, and uses fixed `argv`.
- On first connect, the extension shows the linked repo URL and asks the user to confirm. Treat both the pointer and fetched canvas as untrusted input.
- Note for security-sensitive apps: `chromo.json` exposes the repo path and commit SHA, so teams can keep it behind staging auth/VPN. With no pointer, canvas/Git sync is disabled (comment export/import still works anywhere).
- **Two ways to load the canvas:** with `npx chromo`, it comes from the repo through Git. With only the extension, it comes from `canvasUrl`, an optional copy the team deploys with the app.
  - Publishing is off by default, because anyone who can open the site can read that copy. Use it only on sites behind a login or VPN, or where the designs can be public.
  - `canvasUrl` must be on the same site as `chromo.json`. The extension fetches it from the reviewer's open tab, so their existing login applies, and checks that it is a valid canvas that lists the site in `allowedOrigins`. Its images are published beside it.
  - Without `canvasUrl`, extension-only reviewers can still pin comments on pages and export them, but they see no canvas. The extension says so plainly.

**View-only canvas over deployed apps.** Uses the exact same Option A tab-piped canvas—no framing or CSP header stripping, full login cookies and SSO preserved. Tabs are opened lazily only when the reviewer opens or refreshes a screen (never 15 production tabs at once). Unbuilt wireframes display as saved images or JSON sketches inside the extension canvas.

**Saving comments on `chromo/comments`.**

- Comments live on a separate orphan branch, `chromo/comments`, keeping design files and `main` free of comment commits.
- The extension appends one small file per comment, reply, resolve, or delete using a normal push with retry—never a force push. Standard Git branch permissions apply: like any unprotected Git branch, anyone with push access can force-push or delete it; that is normal Git rather than an extension-enforced guarantee.
- Commit author metadata in plain Git is self-reported unless commits are cryptographically signed and checked against a host API. Always show a clear warning and require human approval before **Fix this** passes comment text into an agent prompt.
- Hosts like Vercel or Netlify may run builds on every branch push; document adding an ignore rule for `chromo/comments`.

**Anchoring, from PagePin.** Each pin stores the page path, viewport size, deployed version, position, and an element fingerprint so it relocates cleanly across localhost, staging, and production (marking missing elements as moved rather than misplacing them). Query strings are stripped and screenshots stay off by default to avoid capturing customer data.

**Two ways to share comments:**

| | Direct (Git + `npx chromo`) | Extension-only (file export/import) |
|---|---|---|
| **Needs** | Chrome extension, `npx chromo`, existing Git login & push access | Chrome extension only (no Git, no CLI, no terminal) |
| **How it works** | `npx chromo` fetches the canvas and pushes per-comment files to `chromo/comments` | Reviewer pins comments, exports `.chromo-comments.json`; a teammate with Git imports it into the extension to apply to `chromo/comments` |
| **Sees the canvas** | Yes, through Git | Only if the site publishes it with `canvasUrl` |
| **Sees others' comments** | Yes, on the canvas (polling/refresh) | Only when a teammate shares a comment file |

**From comment to code.** Locally, **Fix this** lets a developer review the comment text, then sends the comment, element, and page context to the selected agent. Keeping the resulting change marks the comment resolved with a reference to the commit or change.

**Check at work before building:** whether contributors can push to `chromo/comments`, whether push rules restrict commit messages/authors/branch names, and how to exclude `chromo/comments` from CI/preview deploys.

### 9. Setup

There is **no** notarized installer, no bundled Git binary, and no downloaded `gh`/`glab` CLI.

- **Extension-only users (reviewers):** install the Chrome extension, open the site, view the canvas if the site publishes it, pin comments, and export `.chromo-comments.json`. Zero terminal steps.
- **Local developers/designers (`npx chromo`):** run `npx chromo` inside the project folder. On first run it pairs with the extension via a cryptographically random loopback token and opens a single T3-Code-inspired setup screen inside the side panel:
  - Shows each agent CLI (Claude Code, Codex, Cursor, Grok Build, Antigravity) as ready, needs sign-in, outdated, or not installed.
  - One button asks `npx chromo` to run that vendor's official install or sign-in command; **Show details** reveals the exact command, **Set up all** handles several agents, and **Cancel** stops cleanly.
  - Sign-in browser pages open only after a click.
  - Checks that system `git` works for `chromo/comments` when the user enables comment sync, surfacing plain-language remediation (missing push permission, VPN/SSO needed, push-rule rejection, or fallback to `.chromo-comments.json` export).
  - If a tool is missing or signed out later, the inline error includes a **Fix** button pointing straight to that setup step.

Comments always save locally first (with care for `chrome.storage.local` quotas—or IndexedDB for larger comment sets) so a failed push never loses feedback.

## Codebase foundations (Milestone 0)

Inspecting the current repo turned up concrete gaps that must be fixed before building v2 features:

- **Relay bugs & security (`src/background/relay-client.ts`, `relay/src/server.ts`):**
  1. Schema mismatch: `relay-client.ts` sends flat `{ type: "state_update", ...data }`, while `relay/src/server.ts` reads `message.data`.
  2. Takeover ping-pong loop: the 8-char `Math.random()` user ID lives in `chrome.storage.sync`, so two synced browsers share one ID and kick each other on reconnect.
  3. Open CORS (`*`), all-interface bind (`server.listen(PORT)`), and URL-ID-only authentication—replace with crypto random per-device IDs, strict origin checks, and loopback binding for local use.
- **MV3 service worker persistence (`src/background/service-worker.ts`, `src/background/relay-client.ts`):** `activeTabId`, `activeFrameIds`, `activatedTabs`, `pendingReinjects`, and `injectingTabs` live only in memory; `PING_INTERVAL = 30_000` sits right on Chrome's 30 s worker idle cutoff. Persist routing + tab-group state in `chrome.storage.session` and send the keepalive message every 20 s while connected, which resets the idle timer (Chrome 116+). Use `chrome.alarms`, whose minimum is 30 s, only to wake the worker and reconnect after a drop.
- **Manifest & injection:** Add `"tabGroups"` and a web-accessible Before overlay page to `public/manifest.json` (no `"declarativeNetRequest"`, no `"nativeMessaging"`). Fix `ensureContentScript` (currently pings without `frameId`) and top-frame assumptions (`APPLY_TOKEN`/`GET_PAGE_TOKENS` hardcoded to `{ frameId: 0 }`, `TOGGLE_LAYERS_PANE` skipping iframes in `src/content/main.ts`, `onRelayCommand` broadcasting via `sendToTab` with `setTimeout(..., 50)`).
- **Storage keys (`src/background/storage.ts`):** Edits are keyed by lowercased normalized URL (merging case-sensitive routes and preventing per-tab/per-worktree/per-variant separation). Switch to tab/workspace/route keys preserving path case.
- **Framework detection (`src/content/main-world-bridge.ts`):** Repair React 19 source resolution (owner stacks instead of removed `_debugSource`) and Svelte 5 detection/props (replacing Svelte 4 `$$.ctx`/`$set`).
- **Canvas overlay geometry (`src/content/overlay.ts`, `drag-drop.ts`, `resize.ts`, `element-picker.ts`):** Generalize hardcoded 1:1 viewport math and fixed-pixel handles for a zoomed canvas: selection and pins on snapshots, full drag and resize on wireframes. Content scripts cannot be injected into `chrome-extension://` pages, so split this into shared modules the canvas page imports directly.
- **Panel state clearing (`src/panel/App.tsx`):** Stop wiping changes and selection on reloads and on tab switches (`onTabActivated`). Keep them per managed tab, so moving between the canvas and a real tab, or a hot reload, never loses drafts or the diff under review.

## Security

`npx chromo` runs coding agents that can edit files and execute commands, so these are launch requirements:

- **Loopback companion hardening:** bind strictly to `127.0.0.1`, validate `Origin` and `Host` headers (blocks DNS rebinding), and require a cryptographically random pairing token on every WebSocket/request.
- **Extension-hosted canvas:** serving the canvas from `chrome-extension://` keeps it completely isolated from `localhost` app cookies and prevents any webpage from framing or reading it.
- **Zero header stripping:** never remove `Content-Security-Policy` or framing headers on local or production apps.
- **Never expose agent control through the hosted relay:** keep local agent/companion/canvas tools strictly on the loopback companion connection.
- **Hardened `chromo.json` Git handling:** allowlist `https://` and `git@` URLs only, reject `ext::`/`file://`/leading-dash arguments, pass `--no-recurse-submodules`, use fixed `argv` (no shell interpolation), and require first-time user confirmation.
- **Untrusted input into agent prompts:** page DOM, canvas JSON, and comment files/commits are untrusted—never auto-apply comments, always require human review before **Fix this**, and never assume plain-Git commit author strings prove identity.
- **Command & config gating:** ask before running a project's commands the first time, and require explicit confirmation when an agent modifies `package.json` scripts, bundler configs, or Git hooks (remembering worktrees share `$GIT_COMMON_DIR/hooks`) before restarting dev servers.
- **Secrets handling:** do not copy `.env` files into worktrees silently; require opt-in.
- **Privacy on deployed apps:** strip query strings and keep screenshots off by default on comment pins.
- **Snapshot privacy:** snapshots can contain whatever a logged-in user sees, so:
  - **Mask in the page, before anything is sent.** Always blank password, payment, one-time-code, and hidden fields. On deployed apps, blank every form value. Teams can mark anything else with `data-chromo-mask`.
  - **Remove what a picture does not need:** scripts, event handlers, and `<meta>` tags.
  - **Store as little as possible.** Deployed-app snapshots stay in memory and are gone when the canvas closes. Local-app snapshots are kept in the extension's IndexedDB and deleted after 7 days unused. **Clear snapshots** removes them all at once.
  - **Keep them on the computer.** Never put page snapshots in the canvas file, Git, comment exports, or the hosted relay. Agents get only the selected element and its context, not the whole page.
  - **The one exception is deliberate:** saving a reference snapshot of an element puts it in `design/assets/`, where Git can share it. Show a preview and a warning first, with the same masking applied.

## Build order

Each milestone is usable on its own.

| | Milestone | Done when |
|---|---|---|
| **0** | **Foundations:** fix relay schema/ID/auth bugs, persist MV3 SW state in `chrome.storage.session`, 20 s relay keepalive, add `"tabGroups"`, workspace/case-preserving edit keys, React 19 owner stacks + Svelte 5 detection, zoom-aware geometry foundations | Exact dev source hints in React 19/Svelte 5, stable MV3 routing across SW restarts, and clean relay protocol |
| **1** | **Live agents:** `npx chromo` (loopback, `Origin`/`Host`/token auth), T3-style CLI setup screen, picker, switching, per-turn snapshot undo, agent-diff + HMR-settle draft clearing. Claude Code, Codex, Cursor, Grok Build, Antigravity, and custom ACP agents. In-place mode | A real visual edit works end to end across all five agents (with mid-conversation switch and verified diff) without copy-paste |
| **2** | **Before and after:** the page serializer, Git worktree with uncommitted-file snapshot, APFS/reflink `node_modules` clone, second server, hold-to-compare Before overlay, Keep, Discard | Holding the key shows the right Before page at the same route, width, and scroll position on real macOS/Linux test projects (including one with a login), with in-place fallback for fixed-port/Docker apps |
| **3** | **Tab-piped canvas & JSON file:** collapsed Chrome Tab Group, `autoDiscardable: false`, piping snapshots from the Milestone 2 serializer, sandboxed `<iframe srcdoc>` rendering, double-click to real tab, lazy tab pool (6–8 live), `design/*.canvas.json` with companion object-level merge, agent canvas tools | A 20-page app pans smoothly with 6–8 active tabs, keeps each page's captured layout at every zoom level, refreshes snapshots after an agent changes code, preserves login/SSO, and survives concurrent human + agent node edits |
| **4** | **Variants:** worktree-backed code variants (up to 3) piped side by side, one-server variants for fixed-port/Docker projects + canvas wireframe variants + Use this / Discard | Three isolated variants of a section appear side by side, one kept cleanly with no leftover branches/worktrees. The same works one at a time on a fixed-port project |
| **5** | **Comments:** `chromo.json` (hardened URLs), optional published canvas (`canvasUrl`), deployed view-only tab-piped canvas, `chromo/comments` orphan branch push/retry, `.chromo-comments.json` export/import for extension-only reviewers, **Fix this** | A teammate with Git and a reviewer with only the extension both view the canvas and comment on a deployed app (with login/SSO intact, canvas published) and a developer fixes it locally |
| **6** | **Lightweight sketching tools:** frames, CSS auto layout, shapes, text, images, icons, notes, DOM-extracted CSS tokens, static element snapshots, **Build this** | Sketch a new page wireframe next to live piped tabs using project tokens and have the agent build it into a real route |
| **7** | **Scale & polish:** one prompt to up to 3 agents in parallel worktrees, multiple accounts per agent, advanced drawing tools, `.pen`/SVG import, more framework adapters | Three agents design the same section side by side in separate tabs |

Comments need only the canvas from Milestone 3, so Milestone 5 can move ahead of Variants if needed. The `.canvas.json` format lands in Milestone 3 so pages and variants never need migrating.

## Biggest risks

| Risk | Response |
|---|---|
| `rrweb-snapshot` CSSOM/asset fidelity drops styles or auth-gated media | Prototype on 2–3 real logged-in apps (Tailwind, CSS-in-JS, Shadow DOM, private images) before committing to M2; fall back to bitmap snapshots for `<video>`/WebGL/closed Shadow DOM |
| Background tabs throttle or eat RAM on large apps | Keep 6–8 live tabs max in the collapsed group, debounce snapshots on load/HMR settle/return, and dehydrate idle frames to static snapshots |
| Worktree + second server fails on fixed ports, Docker, or rotating auth tokens | Keep in-place mode permanent and first-class; use APFS/reflink CoW clones to prevent `node_modules` corruption |
| Vendor CLI updates break agent connections or sign-in | Version-check CLIs, keep the API-key option, and isolate failures per agent |
| `chromo/comments` triggers CI/preview builds or hits push-rule blocks | Document branch ignore rules; treat `.chromo-comments.json` export/import as a permanent zero-permission path |
| Lightweight canvas sketching grows into a Figma clone | Hold the line—no live component runtime on canvas, no plugins, no multiplayer, no complex vector networks |
| Design file drifts from built code | Code always wins; no two-way sync; built nodes link to their route for side-by-side comparison |

## Borrowing from the references

- **T3 Code** (MIT): Claude Code and Codex connections, CLI install/setup screen and picker, conversation handoff, worktree patterns.
- **Gui** (Apache 2.0): Cursor, Grok Build, and Antigravity ACP connections, React 19 source matching, checkpoints, canvas file handling, variant prompts.
- **`rrweb-snapshot`** (MIT): DOM + CSSOM (`adoptedStyleSheets`, `cssRules`, Shadow DOM, form values) serialization for piping real tabs into the extension canvas.
- **PagePin** (yours): element fingerprints, separate records for replies and deletes, `.chromo-comments.json` export/import.
- **pen.dev:** ideas from the published format only. No code, and our format is separate.

Copied code must keep its license notices. Borrow specific pieces rather than forking any project.

## Still needed

- Two or three real macOS projects to test on before Milestone 2 (at least one with auth/SSO and one with Tailwind or CSS-in-JS).
- Your work rules on pushing to `chromo/comments`, branch names, and ignoring that branch in CI/preview deploys.
- Accounts or API keys for all five agents on the machine used for testing.
- Decision on whether Git teammates or extension-only reviewers will be the majority of commenters (to prioritize polish in Milestone 5).

## Sources

- T3 Code at `9f25a242`: [Claude](https://github.com/pingdotgg/t3code/blob/9f25a242/docs/user/providers-claude.md), [Codex](https://github.com/pingdotgg/t3code/blob/9f25a242/docs/user/providers-codex.md), [Grok Build and Cursor](https://github.com/pingdotgg/t3code/blob/9f25a242/docs/user/providers-grok.md), [Antigravity](https://github.com/pingdotgg/t3code/blob/9f25a242/docs/user/providers-antigravity.md), [ACP](https://github.com/pingdotgg/t3code/blob/9f25a242/docs/user/providers-acp.md), [handoffs](https://github.com/pingdotgg/t3code/blob/9f25a242/docs/user/portable-handoffs.md), [permission modes](https://github.com/pingdotgg/t3code/blob/9f25a242/docs/user/permission-modes.md), [welcome page](https://github.com/pingdotgg/t3code/blob/9f25a242/docs/user/welcome-page.md)
- Gui at `3c892a8`: [agent launch settings](https://github.com/brijr/gui/blob/3c892a8/src/main/agents.ts), [supported agents](https://github.com/brijr/gui/blob/3c892a8/docs/using-gui.md#supported-agents), [variations](https://github.com/brijr/gui/blob/3c892a8/docs/variations.md), [architecture](https://github.com/brijr/gui/blob/3c892a8/docs/architecture.md)
- Chrome Extensions: [`chrome.tabGroups` API](https://developer.chrome.com/docs/extensions/reference/api/tabGroups), [MV3 service worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle/), [WebSockets in service workers](https://developer.chrome.com/docs/extensions/how-to/web-platform/websockets)
- `rrweb`: [snapshot serialization](https://github.com/rrweb-io/rrweb)
- pen.dev: [the .pen format](https://docs.pencil.dev/for-developers/the-pen-format), [design and code](https://docs.pencil.dev/design-and-code/design-to-code)
- PagePin at `560ba13`: [README](https://github.com/joesteinkamp/pagepin/blob/560ba13/README.md)
- Anthropic: [legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)

## Appendix: In-Project Companion & Progressive Enhancement Review

**Status:** Reviewed December 24, 2026 via two independent adversarial design reviews (Claude Opus 5.6 and Codex GPT-6 Luna). The Tier 0 fixes below and the data-only `chromo.config.json` are built; the text that follows records the review as it stood before them.

### Decision

**Reject** the proposed four-tier in-project package architecture (`@chromo/protocol`, Vite/Next dev middleware `/__chromo/*`, `window.__CHROMO__` runtime, `@chromo/review` staging overlay, and `@chromo/codemod`). Keep **Tier 0** (the Chrome extension + external `companion/`) as the single primary architecture.

Most limitations used to justify in-project packages turned out to be ordinary bugs in Tier 0 that can be fixed once, for every user, with nothing installed in the target repo.

### Why the four-tier plan was rejected

- **Premature priority:** The open validation items at the top of this plan—three untested agents (Cursor, Grok Build, Antigravity), real GitHub/GitLab hosts, real SSO, Linux, Docker, and real-app serialization/CoW worktree checks—must come first. There is currently no Next.js or Tailwind browser e2e test in the repo.
- **Two-tier maintenance trap and wrong persona:** "Clean fallbacks" freeze Tier 0 forever, forcing two implementations per feature plus capability detection. Version compatibility grows from two parts guarded by one `OLDEST` constant (`src/background/companion-client.ts`) to four or more pieces pinned inside users' lockfiles. Chromo targets non-technical designers, yet build plugins and runtimes require dev dependencies, bundler config edits, and engineering approval. Installing a plugin inside an After worktree also risks **Keep** copying `package.json`/`vite.config` back to the checkout without `node_modules`, breaking the checkout's running dev server.
- **Security regressions:**
  - Dev middleware `/__chromo/*` is weaker than `companion/src/server.ts` (loopback binding, `Host` check, extension `Origin`, and mutual HMAC proof). In Vite 6.4.1, plugin `configureServer` hooks run before Vite's CORS and host-check middleware; Vite's default CORS allows any localhost port; and `--host` exposes "read-only" routes, source locations, and compile errors to the LAN.
  - `window.__CHROMO__` and `data-chromo-src` are page-controlled and forgeable by page scripts, so they cannot be trusted as capabilities or write targets.
  - Staging builds typically run with `NODE_ENV=production`, contradicting dev-only gating and risking leakage when immutable artifacts are promoted from staging to production.
  - Piping raw console/runtime errors into `PageContext` widens prompt-injection and secret-leakage exposure; `fence()` (`companion/src/prompt.ts`) only escapes the exact closing tag.
  - Tier 4 codemods turn a forgeable DOM attribute into a direct file-write target and contradict the deliberate rule in part 1 that code edits go through the agent.
- **Technical and architectural conflicts:**
  - Interned numeric source tables can transform in different orders across SSR and client module graphs, risking hydration mismatches.
  - Call-site source props leak through `{...rest}`, collide with Radix `asChild` merges, and warn on `Fragment`.
  - DOM source tags consume the 2,000-char `outerHTML` budget (`src/content/style-bridge.ts`) and survive in snapshots because `src/content/serializer.ts` strips only `data-pd-*` (keeping `data-*` values ≤ 60 chars on deployed sites).
  - SSE `/__chromo/events` competes with HTTP/1.1's ~6 connections per origin cap against the 7-tab pool (`src/background/tab-pool.ts`), and server HMR events fire when updates are sent rather than when the browser finishes applying them.
  - `@chromo/next` shares little with Vite (no `configureServer` equivalent, and Turbopack does not run Vite or arbitrary webpack plugins).
  - An in-page `@chromo/review` canvas breaks extension-origin isolation (part 7), reverses "publishing is off by default" (part 8), contaminates snapshots (`serializer.ts` drops only `__pd-` classes) and `settle()`, and hits Safari's 7-day eviction of script-written storage.

### Tier 0 fixes to do first (zero project install)

| Area | Root cause in Tier 0 | Fix |
|---|---|---|
| **React 19 prop preview** | `src/content/main-world-bridge.ts` mutates frozen `current.memoizedProps` (throws in dev strict mode before `overrideProps` runs), while `applyComponentProp` (`src/content/framework-detect.ts`) still returns `true`. | Remove the mutation, capture React's renderer via a `document_start` hook (same pattern as `settle-shim.ts`) so `overrideProps` works with no app package, and return real success/failure. |
| **Call-site source & Server Components** | `main-world-bridge.ts` reads `_debugStack` only from the host fiber. `resolveFrame` (`src/shared/sourcemap.ts`) returns `null` for non-HTTP frames, so compiled `.next/…/chunks/…js` or `Server/file:///…` paths reach `Likely source` (`companion/src/prompt.ts`). | Also read `current._debugStack` on parent component fibers; drop bad hints immediately, then resolve local source maps inside `companion/`. |
| **Tailwind v4 tokens & suggestions** | `collectPageTokens` (`src/content/style-bridge.ts`) inspects only top-level rules, skipping `@layer theme { :root, :host { … } }`; `extractDesignTokens` requires exact `":root"` and ignores `oklch`; `src/content/tailwind-detect.ts` has stale v3 mappings (e.g., `2px → rounded-sm`). | Recurse into CSS grouping/layer rules, match `:root, :host`, accept `oklch`, and update v4 utility scale mappings. |
| **HMR settle & custom commands** | `clearDrafts` (`src/background/session.ts`) waits a fixed 600 ms sleep; `companion/src/companion.ts` forces `needsReload: true` for every user-typed string command, losing hot reload. | Replace the 600 ms sleep with a bounded browser-side DOM settle using `mutationCount()`, and fix `needsReload` for custom commands. |
| **Real-world validation** | No Next.js or Tailwind browser e2e test exists, and several v2 environments remain unverified. | Add a Next 16 + Tailwind v4 browser e2e test, then finish the untested checklist at the top of this plan. |

All five rows are done. The browser test then found four more bugs that only a real Next.js app showed, now fixed:

- Clearing drafts wrote the old computed value back inline, which hid the agent's change after a hot reload. Undo now restores the inline style the page had.
- Next.js writes `AGENTS.md` into each copy it serves, so Keep reported a conflict. A new file the checkout already holds byte for byte no longer counts as a change.
- The agent was given a client component's full path inside the worktree. Source hints are now relative.
- Replacing a theme's own class (`rounded-card`, `bg-brand`) was not named in the suggestion.

### What survives (deferred until after Tier 0 fixes and real-project evidence)

- **Minimal data-only `chromo.config.json`** (only if auto-discovery proves insufficient in practice):
  - Allow only `devCommand`, `setupCommand`, and `routes`; reject unknown keys.
  - Add `chromo.config.json` to `SENSITIVE` in `companion/src/agents/types.ts`.
  - Display both commands in full and require fresh explicit consent whenever either changes—closing the current gap where `setupCommand` bypasses `needsConsent` straight to `/bin/sh -c` (`companion/src/workspaces.ts`) and `src/agent/AgentPanel.tsx` always sends `consent: true`.
  - Omit JS/TS config execution, `envFiles` (path-traversal risk in `workspaces.ts`, which joins and copies filenames directly), `mask` (false safety for extension-only reviewers without the companion), and staging publish settings.
- **Minimal dev-only source tagging** (only if Tier 0 source resolution still fails on a meaningful share of elements across 3–5 real apps after the fixes above):
  - Emit the existing `data-source-loc="file:line:col"` contract already parsed by `sourceFromAttributes` in `src/content/main-world-bridge.ts`.
  - Strip it in `src/content/serializer.ts`.
  - Include zero HTTP endpoints, zero `window.__CHROMO__` global, and zero runtime package.

### Explicitly dropped

- `@chromo/protocol`
- `/__chromo/*` dev-server middleware
- `window.__CHROMO__` in-app global bridge
- `@chromo/react` and `@chromo/runtime`
- `@chromo/review` (if reviewers without Chrome become the majority, scope non-extension staging review as a separate product with its own auth, storage, and CSP review)
- `@chromo/codemod`
