# Daily Repo Opportunity Scan: 2026-12-07

*No commits on master since 2026-07-12 (fa85782). New activity: open PR #155 (`ccr-58df52a0-smgzkz`, 2026-11-29), not yet merged.*

## 1. Net-New Opportunities (High Priority)
- **Merge PR #155: two panel features are broken on master.** Verified: `src/panel/hooks/useStyleChange.ts:31` sends `APPLY_STYLES` (aspect-locked W+H) and `src/panel/App.tsx:33` sends `REMOVE_AUTO_LAYOUT`; `src/content/main.ts:220,234` handles both, but `src/background/service-worker.ts` never forwards either, so they silently do nothing. PR #155 adds the forwarding, tracks the selected frame per tab, and makes `RELAY_APPLY_STYLE` select the element before styling (agent edits currently hit whatever was already selected). Value: restores 2 user-facing features and fixes MCP/agent-sync edits landing on the wrong element. Still needs one manual test in Chrome.
- **Add a guard so this can't happen again.** The worker's `switch` is hand-maintained against the `Message` union in `src/shared/messages.ts`. Add a typed `PANEL_TO_CONTENT` forward list (or an exhaustive `never` check) so `npm run typecheck` fails when a new panel→content message isn't routed.

## 2. Design System & UI Consistency
No new deviations. Prior flag still open: hardcoded `#4f9eff` at `src/panel/sections/FillSection.tsx:72` and `src/panel/sections/StrokeSection.tsx:172` duplicates `--pd-accent`.

## 3. Status of Previous Flags
- **Dead AI/Tokens code** (`AITab.tsx`, `TokensTab.tsx`, `ai.css` import at `src/design-system/index.tsx:51`, `ai-service.ts`): **Open.**
- **Oversized content-script modules** (`layers-panel.ts` 1223 LOC, `main.ts` 1149 LOC): **Open.**
- **Hardcoded accent colors**: **Open.**
- **Process:** 21 scan PRs (#136–#156) are still open and unmerged. Merge one and close the rest, or pause this routine.

## 4. Suggested Action/Execution Plan
`gh pr checkout 155 && npm run typecheck && npm run build` → load `dist/` in Chrome, test aspect-locked resize, Remove Auto Layout and an MCP relay edit, then merge.
