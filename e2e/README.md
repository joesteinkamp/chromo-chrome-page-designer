# Browser tests

Each script starts its own Chrome, project and server, prints `ok` or `FAIL` per check, and stops within about a minute (`next-tailwind` allows three). They can run at the same time.

```bash
npm run build && (cd companion && npm install && npm run build)
export CHROMO_CHROME="/path/to/Google Chrome for Testing"   # regular Chrome cannot load unpacked extensions from the command line
node e2e/canvas-pages.mjs
```

| Script | Covers |
|---|---|
| `snapshots`, `frozen` | Page pictures, privacy, hidden tabs |
| `session worktree`, `session inplace` | Before and After, drafts, Keep |
| `panel`, `comments` | Side panel, pins, Git and file sharing |
| `canvas-pages`, `canvas-design`, `canvas-site`, `canvas-scale` | Canvas |
| `canvas-variants servers`, `canvas-variants one-at-a-time` | Variants |
| `variant-picture` | Every agent gets the design's picture when making several versions |
| `one-time-setup [prompt]` | The setup prompt, then opening projects from the panel. `prompt` adds the project during setup |
| `mcp` | An agent started elsewhere, through `chromo mcp` |
| `sign-in` | Pages behind company sign-in on another site |
| `slow-page` | A page that never finishes loading, and a sign-in server on this computer |
| `relay` | Online relay |
| `next-tailwind` | A Next.js 16, React 19 and Tailwind v4 app, from live props to Keep. Installs the app's packages once into the temp folder, or uses `CHROMO_NEXT_APP` |
| `foundations` | Needs `CHROMO_APPS`: a folder with Vite apps `react` and `svelte` |
| `adapters` | Needs `CHROMO_ADAPTERS`: a folder with apps `astro` and `ng` |

Set `SHOTS=<folder>` to save screenshots. `npm run docs:check` does the same kind of check for every story in the design system site.
