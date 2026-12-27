# Changelog

## [Unreleased]

## [0.4.2] - 2026-12-26

### Added

- **Windows support.** Setup, projects, agents, separate copies and the local MCP server now work on Windows. Before, setup refused to run there and people had to start `npx chromo` by hand. Browsers find the helper through the registry, agents reach it through a named pipe, and `.cmd` programs are started with strict escaping instead of a general shell, so text in a prompt or a path cannot become a command. Considered and rejected: the `cross-spawn` package, because setup copies the helper without installing packages, and one registry entry per detected browser, because missing one fails silently. Tested on Windows in CI, not yet with a live browser. (2026-12-26, Neon)

### Fixed

- An agent using ACP could edit a file on another Windows drive without asking. (2026-12-26, Neon)

### Removed

- What was left of the AI and Tokens tabs, and the API key setting in Options. The tabs were removed in 0.3.0 and agents do this work now. Keys saved for them are deleted when the extension updates. Editing token values went with them; saved token edits still replay and export. (2026-12-26, Neon)

## [0.4.1] - 2026-12-25

### Fixed

- Build this now sends the design's picture to every agent when making several versions. Before, only single-version prompts included it, so agents making variants worked from the design's data alone. (2026-12-25, Claude)

## [0.4.0] - 2026-12-25

### Added

- **Design system** based on Astryx, used by the panel, canvas, popup, options and on-page overlays, with light and dark modes. `npm run docs` opens a site with every component and state.
- **One-time setup.** Choose **Copy prompt** in the Agent tab and paste it into your coding agent. After that, projects open from the side panel with no terminal and no pairing code. This adds a Chrome permission to talk to programs on your computer.
- **Use Page Designer from other agents.** A local MCP server lets agents in a terminal or an editor see your selection and edits, preview changes and use the canvas. Choose **Copy connect prompt** in the Agent tab.
- Optional `chromo.config.json` with `devCommand`, `setupCommand` and `routes`. Its commands need your agreement, and again when they change. (2026-12-24, Claude)

### Changed

- Simpler Agent tab: the first prompt starts your site, with everything else under **Options**. Permissions and versions share one menu, the project has its own menu, and file changes start closed.
- **Send Changes** shows only in the Edit tab and can hand edits to an agent. The Edit tab lists the main shortcuts first.
- The **Agent Sync** switch is gone from the Edit tab. Agents on your computer connect without it, and nothing leaves your computer for that. The online relay is now in Options, and stays on for people who already use it.
- A notice says when the page you are viewing is not from the open project.

### Fixed

- Closed the remaining v2 plan gaps. Codex approvals always go to the user, because its own reviewer was bypassing Ask first. A fully read-only Codex was rejected because it asked before every edit. Also fixed company sign-in on the canvas, sites that are already running, and variants on low memory. (2026-12-24, Claude)
- React 19 prop previews, source places for Server Components, Tailwind v4 tokens and hot reload after custom commands. (2026-12-24, Claude)

## [0.3.0] - 2026-12-23

### Added

- **Agents that change real code.** Prompt Claude Code, Codex, Cursor, Grok Build, Antigravity or any ACP agent about a project from the side panel, with file diffs and undo for each change.
- **Before and After.** Agents work in a separate copy of the project with its own server. Hold B on the page to see it as it was, then Keep or Discard.
- **Canvas.** Pages from real tabs side by side as static pictures that update after agent changes, plus frames, shapes, a pen, auto layout, linked copies, SVG and `.pen` import, saved elements and **Build this**. Saved as `design/*.canvas.json`.
- **Variants.** Up to three versions from one or several agents, on their own servers or one at a time, with **Use this**, **Tweak** and borrowing from another variant.
- **Comments** pinned to elements or designs on local and deployed sites, shared through a separate Git branch or a file, with **Fix this**.
- Component names and source places for React 19, Svelte 5, Astro and Angular (names only).
- Comprehensive documentation for the **Agent Sync (MCP)** feature in `README.md` (detailing the architecture, setup process for clients like Claude Code, available tools, and local development/relay configuration).
- Multi-shadow effects list: stack drop and inset shadows with per-layer color/X/Y/blur/spread controls and add/remove.
- Background (backdrop) blur slider beside Layer blur; blend-mode menu including plus-lighter in the section now named Appearance; italic toggle in Typography.
- Aspect-ratio lock between W and H that co-writes proportional values as one undoable batch, resets per selection, and disables on non-px values.
- Layers tree shows framework component names (Figma purple) on component-root rows and a hover eye that hides/shows elements as undoable changes.
- Design-token swatches bind var(--name) instead of baking in the resolved value, so exported changesets speak the codebase's design system.
- Marquee (rubber-band) selection: drag from empty page space to select the intersecting elements at the enclosing container's level.
- Multi-select property editing with Figma-style "Mixed" placeholders across all panel controls — numeric fields, units, colors, dropdowns, and sliders; committing a value applies to the whole selection as one undo step.
- Right-click context menu with keyboard shortcuts as labels; commands act on the full selection, and right-clicking outside the selection selects the target first.
- Figma-style selection model: click selects at container depth with level memory, double-click drills into children (inline text edit on leaves), Cmd/Ctrl+click selects the deepest element, and the hover outline previews what a click will select. On pages without sectioning tags, the first click resolves to the highest non-page-sized ancestor rather than a leaf.
- Smart alignment guides and snapping while dragging — sibling and parent edges/centers within 5px attract the dragged box, with red guide lines; holding Cmd/Ctrl temporarily disables snapping.
- Alt+hover distance measurement between the selection and any hovered element, on both axes, for separated and nested boxes.
- Alt+drag duplicates the element; selection follows the copy and the whole gesture is a single undo step.
- Element copy/paste (Cmd+C/V) — pastes into the selected container, or after non-container selections — and a style clipboard (Cmd+Alt+C/V) carrying paint/text/effect properties without touching layout.
- Numeric panel inputs: Shift+arrow and Shift+scrub step ×10, and math expressions ("100+24", "300/2") evaluate on commit.
- Expanded the panel's empty-state hint grid to teach the new gestures.

### Changed

- Hide element rebound from Cmd+H to Shift+Cmd+H — macOS reserves Cmd+H, so the old binding never reached the page.
- Esc now selects the parent element (Figma-style climb out of a deep selection), deselecting only at the top level.
- Split the Send Changes menu's "Copy Change Instructions" action, which silently downloaded before/after screenshots as a side effect, into three explicit options: Copy Change Instructions (copies only), Save Before & After Screenshots (downloads only), and Copy Instructions & Save Screenshots (does both). Removed the now-redundant single-shot "Copy Screenshot"/"Save Screenshot" items.

### Fixed

- Screenshots (both before/after and user captures) now temporarily hide all Page Designer overlays, outlines, comment pins, spacing boxes, and panel UI elements before snapshotting, ensuring clean images without cluttering annotations.
- Undoing the hide of an SVG element no longer wedges the entire undo stack; the layers eye stays in sync with undo/redo.
- Blur sliders preserve other filter functions (e.g. saturate()) instead of overwriting the whole filter list.
- Multi-selection state no longer desyncs between the panel and the page after the first edit, and the "Mixed" sentinel can never be committed as literal CSS.
- Batched gestures undo as one step: duplicate/move changes now join undo batches, style-change coalescing respects batch boundaries, and cancelled drags no longer leak an open batch into later edits.
- Undo after an alt-drag reorder no longer removes the wrong element (duplicate changes keep live clone references).
- Redo and saved-session replay of pastes/duplicates re-insert at the recorded destination instead of next to the source; duplicates now replay at all.
- The click that ends a drag no longer re-selects whatever sits under the cursor.
- Alt-measure lines clear on scroll, window blur, and when hovering the overlay UI instead of stranding at stale positions.
- Sibling-distance and measurement overlays unified on a single measurement red with larger, legible labels.

### Removed

- Tokens and AI tabs from the panel and design system preview as they are no longer valuable enough.
- Unused state variables, message listeners, imports, and the design tokens quick-link from the empty state in the App component.
