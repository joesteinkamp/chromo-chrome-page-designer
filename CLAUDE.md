# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Is

A Chrome extension (Manifest V3) called **Page Designer** that lets non-technical designers visually edit any live webpage using a Figma-like interface. Users hover to select elements, edit properties in a side panel, and export structured changesets for developer handoff via Claude Code or Codex.

## Commands

```bash
npm run build      # Build extension to dist/
npm run dev        # Build in watch mode
npm run typecheck  # TypeScript type checking (no emit)
npm run theme      # Rebuild the theme files after editing src/ds/theme/chromo.ts
npm run docs       # Design system site (docs:build writes docs-dist/)
npm run docs:check # Opens every story in light and dark; needs CHROMO_CHROME
cd companion && npm test   # Build and test the companion
node e2e/<name>.mjs        # Browser tests; build both first, see e2e/README.md
```

To test: load `dist/` as an unpacked extension in `chrome://extensions` (enable Developer Mode).

## Architecture

Separate Vite entry points:

| Context | Entry | Runtime | Notes |
|---|---|---|---|
| **Content Script** | `src/content/main.ts` | Injected into every page | Vanilla TS only (no React). Manages overlay, element picker, drag/resize, inline edit. Bundled as IIFE. |
| **Side Panel** | `src/panel/index.tsx` | Chrome Side Panel API | React app. Figma-like property inspector. Communicates with content script via `chrome.runtime.sendMessage`. |
| **Background Worker** | `src/background/service-worker.ts` | Service worker | Message relay between content script and side panel. Handles storage and screenshots. |
| **Popup** | `src/popup/index.tsx` | Browser action popup | Minimal — just opens side panel. |
| **Canvas** | `src/canvas/index.tsx` | Extension page | React app. Pages as static snapshots plus editable designs. State in `store.ts`, geometry in `geometry.ts`. |
| **Before** | `src/before/index.ts` | Extension page in an iframe | Shows the stored Before snapshot while B is held. |
| **Options** | `src/options/index.tsx` | Options page | Preferences and the online relay. |

### Communication Flow

```
Content Script ←→ Background Worker ←→ Side Panel
     ↕
  Host Page DOM
```

All cross-context messages use the discriminated union type in `src/shared/messages.ts`. Content script sends `ELEMENT_SELECTED` with computed styles; side panel sends `APPLY_STYLE` back.

### v2: companion, canvas, comments

- `companion/` is the Node program run in the user's project. It runs agents, worktrees, dev servers, the canvas file and Git comments. Its pure modules (`canvas-model`, `comments-model`, `protocol`) are imported by the extension too.
- `chromo setup` installs `companion/src/host.ts` as a native messaging host, which starts projects as detached `cli.js --managed` programs. It may only start folders in the saved list (picked by the user, or added with `setup --project`). `src/agent/setup-prompt.ts` holds the prompt people paste into their agent; keep it in step with `companion/src/cli.ts`. Raise `OLDEST` in `companion-client.ts` when the extension needs a newer helper.
- Agents started elsewhere use `chromo mcp` (`companion/src/bridge.ts`): stdio → a socket (a named pipe on Windows) → `host.ts` → `src/background/mcp.ts`. Tools are listed in `companion/src/mcp.ts`. The line is open only while the side panel or canvas is. `relay/` is the separate online relay, off by default (Options page).
- `companion/src/windows.ts` holds what Windows does differently. Start child programs only through `start` / `startShell` in `companion/src/exec.ts` (never a bare `spawn`). `companion/test/windows.test.mjs` runs only in the Windows workflow (`.github/workflows/windows.yml`).
- `src/shared/app.ts` defines calls between extension pages and the worker (`app()`, `rpc()` for the companion). `messages.ts` is only for page editing. Web pages may call only handlers registered with `fromPages`.
- `src/background/tab-pool.ts` owns the hidden tabs. Hidden tabs run no animation frames (`settle-shim.ts` helps), and Chrome freezes them in a collapsed group unless they hold a lock (`awake` in `v2.ts`).
- Snapshots of deployed sites are never stored, and form values there are always masked (`serializer.ts`).
- `data-pd-id` values are only valid for one page load (`session`). Otherwise find elements again with `shared/fingerprint.ts`.

### Design system

- `src/ds` is Astryx (`@astryxdesign/core`) with a dense Chromo theme, plus our own components. Extension pages import controls from `src/ds`, not from Astryx, and use its tokens for color, space and type.
- Edit only `src/ds/theme/chromo.ts`, then run `npm run theme`. It writes the other theme files and `src/content/overlay-tokens.css`, which gives on-page overlays the same colors without loading the theme into the page.
- Astryx CSS is in layers, so any unlayered rule of ours beats it. Watch for old rules that style a wrapper as if it were the control.
- `docs-site/` shows the real components, panel, canvas and page script with a mocked `chrome`. A new component or state needs a story there and an entry in `catalog.ts`; `npm run docs:check` fails for components without a page. `scripts/docs-fixtures.mjs` records the sample data again.

### Key Design Decisions

- **Chrome Side Panel API** (not Shadow DOM sidebar) — native, resizable, persists across navigation
- **Content script is vanilla TS** — no React, no framework. Keeps overlay lightweight and avoids interfering with the host page
- **Figma-native terminology** in the UI — "Fill" not "background-color", "Stroke" not "border", "Auto layout" not "flexbox" (see `src/shared/css-mapping.ts`)
- **`__pd-` prefix** on all injected DOM elements/classes to avoid collisions with host page
- Overlay elements use `position: fixed` + `z-index: 2147483647` + `!important` styles
- Element picker intercepts events in capture phase (`{ capture: true }`) and calls `stopPropagation()` to prevent page interaction
- CSS selector generation (`src/shared/selector.ts`) produces stable, readable selectors for change tracking and developer handoff

### Build Notes

- Vite multi-entry config in `vite.config.ts`
- Content script output must be IIFE (no ES module imports) — Vite handles this automatically since it's a JS-only entry
- `content.css` is copied to `dist/content/` via a custom Vite plugin (not imported by HTML)
- HTML files (`panel.html`, `popup.html`, `options.html`) are at project root (not in `public/`) to avoid publicDir duplication
- `public/` contains only static assets copied as-is: `manifest.json`, `icons/`
- `base: ""` in Vite config ensures relative asset paths (`./assets/...`) for extension compatibility

## Project Structure

```
src/shared/          # Types, messages, constants shared across all contexts
src/content/         # Content script (vanilla TS) — overlay, picker, interactions
src/panel/           # Side panel React app — property inspector, change log
src/background/      # Service worker — message relay, storage, screenshots
src/popup/           # Popup (React) — opens side panel
src/options/         # Options page (React) — preferences and the online relay
src/agent/           # Agent, setup and comment panels, shared by side panel and canvas
src/canvas/          # Canvas page
companion/           # The `chromo` command
e2e/                 # Browser tests
src/ds/              # Design system: theme and components
docs-site/           # Design system site
```
