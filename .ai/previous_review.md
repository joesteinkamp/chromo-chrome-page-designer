# Daily Repo Opportunity Scan: 2026-12-28

> Baseline: the 2026-12-14 report in unmerged PR #158, because `.ai/previous_review.md` has never reached `master`. Reviewed through `89faf93` (#171).
> Checks run on this commit: typecheck, build, companion tests (70 pass, 6 Windows-only skipped), `docs:check` (526 story views, 0 problems), `e2e/panel` and `e2e/mcp`. All pass.

## 1. Net-New Opportunities (High Priority)

1. **Run the existing checks on every PR.** The only PR workflow is `.github/workflows/windows.yml`, which builds the companion and runs one test file. Typecheck and the extension build run only in `release.yml`; the full companion suite runs only at npm publish; `docs:check` and `e2e/` never run in CI. **Unlock:** agent-written PRs get checked before merge, and the design-system coverage rule is enforced instead of remembered. Start with typecheck, build, companion tests and `docs:check`; add e2e after that.
2. **Minify the production build.** `vite.config.ts:89` and `:136` set `minify: false`. Running esbuild's minifier over today's output takes `content/main.js` from 275 to 147 KB, the service worker from 82 to 49 KB, and page scripts from 3.26 to 1.43 MB. **Unlock:** about half the script to parse when the editor is injected or the panel opens. Keep `--watch` builds unminified, and rerun `e2e/` because `react-hook` and `main-world-bridge` run inside host pages.
3. **Delete the dead `RELAY_*` route.** Nothing sends `RELAY_APPLY_STYLE`, `RELAY_APPLY_TEXT`, `RELAY_SELECT_ELEMENT` or `RELAY_GET_STATE`; relay and MCP edits both go through `applyDraft` (`src/background/drafts.ts`). Remove the cases at `service-worker.ts:298-334` and the variants at `messages.ts:102-105`. **Unlock:** one path for agent edits, and 5 of the 7 remaining `as Message` casts go with it.

## 2. Design System & UI Consistency

- **Four hand-built popovers beside the design system's `Popover`.** `FontPicker.tsx:27`, `ColorPicker.tsx:317`, `UnitInput.tsx:75` and `agent/Picker.tsx:15` each write their own open state and outside-click listener. Behavior has drifted: Escape does not close the color popover, and `UnitInput` options respond only to `onMouseDown`, so the keyboard cannot choose a unit. Refactor: move the unit menu to `DropdownMenu` and the other three to `Popover`, both from `src/ds`.
- **Label scrubbing is written twice.** `NumberInput.tsx` and `UnitInput.tsx` have near-identical drag and math-parsing code. Extract `useScrub` and a shared `parseNumeric` in `expr.ts`.
- **The edit flash never shows.** `content/content.css:163-164` puts `!important` inside `@keyframes __pd-flash`, and CSS ignores such declarations. In Chromium the animated `box-shadow` is `none` today and draws once `!important` is removed. Remove it from both lines and replace the hardcoded `rgba(79, 158, 255, …)` with `--__pd-select`.
- **Old accent literals.** The pen preview in `canvas/Stage.tsx:438-439` uses `#4f9eff` where the rest of the canvas uses `--cv-select`.

## 3. Status of Previous Flags

- **Unreachable AI/Tokens code:** done in #171.
- **Second accent `#0c8ce9` and missing warning/danger tokens:** done; the Astryx theme (#164) replaced them.
- **Exhaustive message routing:** open. The worker's switch still has no `never` check. `as Message` casts are down from 10 to 7.

## 4. Suggested Action/Execution Plan

```bash
claude -p "Add .github/workflows/ci.yml, triggered on pull_request with contents: read, with parallel jobs: (1) npm ci, npm run typecheck, npm run build; (2) in companion/, npm ci and npm test; (3) npm ci, install Chrome for Testing, set CHROMO_CHROME to its path (make sure Chrome's sandbox can start on the runner), npm run docs:check. Match the action versions in windows.yml, and do not change existing workflows."
```
