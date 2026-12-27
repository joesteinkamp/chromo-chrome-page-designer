# Page Designer

A Chrome extension that lets you visually edit any live webpage using a Figma-like interface. Select elements, adjust styles with visual controls, drag to rearrange, resize, edit text inline, and export structured changesets for developer handoff.

## Quick Start

### Install from a Release (no build required)

For users whose IT blocks the Chrome Web Store:

1. Go to [Releases](https://github.com/joesteinkamp/chromo-chrome-page-designer/releases) and download `chromo-design-<version>.zip` from the latest release.
2. Unzip it somewhere permanent (e.g. `~/chromo-design/`). Chrome loads the folder by reference — if you delete or move it, the extension breaks.
3. Open `chrome://extensions` and enable **Developer mode** (top-right).
4. Click **Load unpacked** and select the unzipped folder.

To update: download the new zip, replace the folder contents, then click the refresh icon on the extension's card in `chrome://extensions`.

### Build from source

Prerequisites: [Node.js](https://nodejs.org/) v20+, Google Chrome v120+.

```bash
git clone https://github.com/joesteinkamp/chromo-chrome-page-designer.git
cd chromo-chrome-page-designer
npm install
npm run build
```

Then load `dist/` as an unpacked extension (steps 3–4 above).

### Publishing a new release (maintainers)

Bump the version in `public/manifest.json`, `companion/package.json` (plus `companion/package-lock.json` via `npm version <version> --no-git-tag-version`), and the `clientInfo.version` values in `companion/src/agents/acp.ts` and `companion/src/agents/codex.ts` together (a companion test checks they agree).

Publish the `chromo` npm package **first**, because the setup prompt installs `chromo@latest`:

1. After merging the version bump to `master`, run **Publish chromo to npm** from the Actions tab or with `gh workflow run publish-chromo.yml`. It needs no npm sign-in. npm must list `publish-chromo.yml` as a trusted publisher of the package, with `npm publish` allowed. Add it when a new version is ready, because npm drops it if nothing is published within 2 days.
2. Once `npm view chromo version` shows the new version, push the matching tag:

```bash
git tag v<version>
git push origin v<version>
```

The `Release` GitHub Action builds `dist/`, zips it, and attaches the zip to a new GitHub Release. You can also trigger it manually from the Actions tab for an unreleased build artifact.

### Development

```bash
npm run dev        # Build in watch mode — rebuilds on file changes
npm run build      # Production build to dist/
npm run typecheck  # TypeScript type checking
npm run docs       # Design system site: every component and state, including the canvas
```

After making changes, go to `chrome://extensions` and click the refresh icon on the Page Designer card to reload.

## Edit code, compare and design with agents (v2)

The extension works on its own for visual edits. To have a coding agent change your real code, set up the helper once.

### 1. Set up once

You need Node 20 or later and at least one agent installed and signed in: Claude Code, Codex, Cursor, Grok Build or Antigravity. You can also add any agent that speaks ACP. The helper runs those programs as they are. It never reads your logins.

1. Open the **Agent** tab in the side panel and choose **Copy prompt**.
2. Paste it into your coding agent, best in the folder with your site's code. It sets up every Chrome-based browser on your computer and adds that folder as a project.
3. Go back to the panel. It opens the project by itself.

To add more projects, open the project's menu and choose **Switch project**, then **Add a project**. The helper starts when you open a project. It stops with **Close project**, a few minutes after you quit the browser, or after 15 unused minutes with no session open. It keeps running while there are changes you have not kept.

If you move the unpacked extension to another folder, its id changes, so run setup again. To undo setup, run `npx chromo setup --remove`. To run the command yourself, open **Do it yourself in a terminal** in the panel. It works on macOS, Linux and Windows. On Windows, run it in PowerShell, not in WSL.

### 2. Ask for a change

Select something on the page, write what should change and choose **Send**. Your first prompt also starts your site. **Options** sets how agents work:

- **In a separate copy** makes a separate copy of your project (a Git worktree) with its own server. Agents work there. Hold **B** on the page to see it as it was. **Keep** adds the result to your project, uncommitted. **More → Discard and end** deletes it.
- **In your files** edits them directly. Use it for fixed ports and Docker. Each change can be undone. If your site is already running, such as with `docker compose up`, enter its address there too.

### 3. Use the canvas

Choose **Canvas** in the side panel to see your pages side by side.

- Pages are pictures of real tabs, with your sign-in. Zooming or resizing never changes their layout. They update after an agent changes the code.
- Click an element to inspect it or prompt about it. Double-click to open the real tab and edit.
- Press **F** to draw a frame, then **Build this** to turn it into code. Shapes, text, a pen, auto layout, images, and SVG and `.pen` import are there too.
- Ask for 2 or 3 variants, even from different agents, and pick one with **Use this**.
- The canvas is saved in `design/*.canvas.json`. People and agents can both edit it.

### 4. Comment on a deployed site

Add `/chromo.json` to the site:

```json
{ "chromo": 1, "repo": "https://github.com/you/app.git", "canvas": "design/home.canvas.json", "canvasUrl": "/chromo/home.json" }
```

People with access to the repository share comments through a separate `chromo/comments` branch. Reviewers with only the extension can comment and export a file. `canvasUrl` is optional. Publish the canvas there only if they should see it. Mark anything private with `data-chromo-mask`, and it is left out of every picture.

Some hosts build every branch you push, so tell them to skip `chromo/comments`:

- **Vercel:** in the project's Git settings, set **Ignored Build Step** to `[ "$VERCEL_GIT_COMMIT_REF" = "chromo/comments" ]`.
- **Netlify:** under **Branches and deploy contexts**, deploy only the branches you choose, not all of them.
- **Other CI:** the branch holds only comment files, with no workflow of its own. Exclude it if your organization adds a shared pipeline to every branch.

If your repository's rules block the branch, the Comments tab says why. You can still export and import comment files.

### Known limits

- Tested with real edits: Claude Code, Codex and Antigravity 1.6.4. Cursor and Grok Build are built but not yet tested with a real edit.
- Antigravity edits files without asking, so it has no "Ask first" mode. It still asks before running commands.
- Tested on macOS, and on Ubuntu with Docker Compose. On Windows, the helper is tested automatically but not yet with a live browser and real agents. A site that is already running is not found by itself there, so enter its address under **Options**. Commands you type run in Command Prompt, so write `set "PORT={port}" && npm run dev`, not `PORT={port} npm run dev`.
- Comment sync was tested with GitHub, not GitLab.
- Company sign-in was tested with a sample identity provider, not a real one such as Okta. Sign in to the app in a normal tab first.
- React prop previews need a development build. Without React DevTools installed, reload the page once after opening the editor.
- Video and WebGL show a placeholder on pictures of deployed sites.

## How to Use

1. Navigate to any webpage
2. Click the **Page Designer** extension icon in the toolbar
3. The side panel opens and the editor activates

### Selecting Elements
- **Hover** over the page — elements highlight with a blue dashed border
- **Click** an element to select it — shows a solid blue border with resize handles and a dimension badge
- The side panel populates with the element's properties

### Editing

| Action | How |
|---|---|
| **Edit text** | Double-click a selected text element |
| **Move elements** | Click and drag a selected element to a new position |
| **Resize** | Drag the white corner/edge handles (Shift toggles aspect ratio lock; locked by default for images) |
| **Replace image** | Select an `<img>` — a toolbar appears with Replace (file picker) and URL buttons |
| **Change styles** | Use the Design or Typography tabs in the side panel |

### Side Panel Tabs

**Design** — Visual controls organized like Figma's inspect panel:
- **Dimensions** — Width and height with unit selector (px/rem/em/%)
- **Auto Layout** — Flex direction, alignment grid, gap, wrap (appears for flex containers; "Add auto layout" button for others)
- **Fill** — Background color picker with opacity slider
- **Stroke** — Border color, width, and style
- **Corner Radius** — Linked or per-corner radius controls
- **Shadow** — Drop/inset shadow with x/y/blur/spread/color
- **Opacity** — Element opacity slider
- **Blur** — Filter blur slider

**Typography** — Text-specific controls:
- Font family and weight
- Font size, line height, letter spacing
- Text alignment, transform, decoration
- Text color

All changes apply instantly to the page.

### Change Tracking & Export

The **Changes** tab records every edit made during a session:
- View a timestamped log of all changes with per-change undo
- **Copy JSON** — structured changeset for Claude Code / Codex (selector + property + old/new values)
- **Copy Summary** — human-readable markdown for GitHub issues or Slack

### Persistence & Screenshots

- **Save** — save edits for the current URL (persists in chrome.storage)
- **Restore** — replay saved edits when revisiting a page
- **Screenshot** (📷) — download a PNG of the current viewport

## Use Page Designer from other agents (MCP)

Agents you run elsewhere, such as in a terminal or an editor, can see what you selected and edited on a page and try changes there.

1. Set up the helper once, as described above.
2. In the **Agent** tab, open the project's menu, choose **Manage agents**, then **Use Page Designer from other agents** and **Copy connect prompt**. It is also at the bottom of the project list.
3. Paste the prompt into your agent. It adds this MCP server to its own settings:

   ```bash
   claude mcp add --scope user page-designer -- "$HOME/.chromo/chromo" mcp
   ```

   On Windows:

   ```powershell
   claude mcp add --scope user page-designer -- node "C:\Users\you\.chromo\app\dist\cli.js" mcp
   ```

There is nothing to switch on. It works while the side panel or the canvas is open. It runs on your computer and opens no network port. Your agent still sends what it reads to its own service.

### Available MCP Tools

Your agent gets these tools:

| Tool | Parameters | Description |
|---|---|---|
| `get_page_info` | None | Returns the current page URL and title. |
| `get_selected_element` | None | Returns the tag, CSS selector, classes, computed styles, and component context of the selected element. |
| `get_changes` | None | Returns a structured list of all tracked modifications. |
| `get_change_summary` | None | Returns a human-readable markdown summary of the changes. |
| `apply_style` | `selector`, `property`, `value` | Applies a CSS style change live in the browser. |
| `apply_text` | `selector`, `text` | Updates the text content of an element live. |
| `get_element_styles` | `selector`, `properties` (optional) | Returns computed styles for any element on the page. |
| `resolve_change` | `changeId` | Marks a tracked change as resolved/implemented. |
| `canvas_list`, `canvas_get`, `canvas_apply`, `canvas_mark_built` | See the tool list | Read and edit the canvases of the open project. |

---

### Agents on another computer

An agent that does not run on your computer can use the online relay instead. Turn it on in the extension's **Options** page and copy the address. It sends the page address, the selected element and your edits through a server on the internet, so it is off unless you turn it on. It has no canvas tools.

### Running the Relay Locally (Development)

If you are developing Page Designer or want to self-host the relay server:

1. **Start the local Relay Server**:
   ```bash
   cd relay
   npm install
   npm run dev
   ```
   This starts the server on port `3847`.

2. **Configure the Extension to use the Local Relay**:
   The relay listens on `127.0.0.1` only. A hosted deployment must set `HOST=0.0.0.0`, and only extension
   versions from 0.3.0 can connect to it (older ones used short IDs, which are now refused).

   Since the extension defaults to the production relay, you need to set a local override. Open the extension's Options/Popup page developer console and run:
   ```javascript
   chrome.storage.sync.set({ relayUrlOverride: "ws://localhost:3847" });
   ```
   Reload the extension to apply the change. The **Options** page then shows an address on `http://localhost:3847/mcp/<userId>`.

## Architecture

```
Content Script ←→ Background Worker ←→ Side Panel
     ↕
  Host Page DOM
```

| Context | Tech | Role |
|---|---|---|
| Content Script | Vanilla TypeScript | Injected into pages. Overlay, element picker, drag/drop, resize, inline editing. |
| Side Panel | React + TypeScript | Figma-like property inspector with visual controls. |
| Background Worker | TypeScript | Message relay between content script and side panel. |

The content script uses no frameworks to stay lightweight and avoid interfering with host pages. All extension UI injected into pages uses `__pd-` prefixed classes with `!important` styles to prevent CSS collisions.

## Project Structure

```
src/
├── shared/          # Types, messages, constants shared across contexts
├── content/         # Content script — overlay, picker, drag, resize, edit
├── panel/           # Side panel React app
│   ├── controls/    # Reusable Figma-style controls (NumberInput, ColorPicker, etc.)
│   ├── sections/    # Design tab sections (Fill, Stroke, Shadow, etc.)
│   ├── components/  # Tab components (DesignTab, TypographyTab, ElementInfo)
│   └── hooks/       # React hooks (useElementData, useStyleChange)
├── background/      # Service worker
├── popup/           # Extension popup (opens side panel)
└── options/         # Settings page
```

## JSON Changeset Format

The export format is designed for consumption by AI coding tools:

```json
{
  "url": "https://example.com/page",
  "timestamp": "2026-03-24T10:30:00Z",
  "description": "2 style changes, 1 text edit",
  "changes": [
    {
      "type": "style",
      "selector": "#hero > h1",
      "property": "font-size",
      "from": "32px",
      "to": "48px"
    }
  ]
}
```

## License

MIT
