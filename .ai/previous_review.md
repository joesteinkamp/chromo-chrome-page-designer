# Daily Repo Opportunity Scan: 2026-12-14

> Baseline run: no prior `.ai/previous_review.md` existed, so everything below is new. Last commit in the window: `a59ff7e` (#155, service-worker routing fixes).

## 1. Net-New Opportunities (High Priority)

1. **Make message routing exhaustive at compile time.** `src/background/service-worker.ts` (`chrome.runtime.onMessage` switch, ~L120–145) relays panel→content messages through a hand-maintained `case` list with no `default: assertNever(message)`. #155 had to fix exactly this class of bug: `APPLY_STYLES` and `REMOVE_AUTO_LAYOUT` were silently dropped. Today every panel-sent type is handled again, but nothing stops the next one being dropped. **Unlock:** split `Message` in `src/shared/messages.ts` into `PanelToContent | ContentToPanel | WorkerOnly` unions, relay every `PanelToContent` generically, and add a `never` check so a missing route fails `npm run typecheck`. Also replace the 10 `as Message` casts (L321–349, L789–828) with `satisfies Message`. These casts are how malformed relay payloads get past the type checker.
2. **The AI pipeline can't be reached from the UI: delete it or wire it back in.** `e39c7ac` removed the Tokens/AI tabs from `App.tsx`, but these files are still in the repo: `src/panel/components/AITab.tsx` (546 lines), `TokensTab.tsx` (172), `ai.css` (483), `tokens.css` (125), `src/background/ai-service.ts` (267), the `AI_*` message variants (`messages.ts` L118–122) and their worker handlers (L354–375). Nothing imports the two tabs, and `AITab` is the only place that collected the API key. That leaves the worker's AI handlers unreachable. `src/design-system/index.tsx:51` still imports `ai.css`, so the dead styles get into the design-system preview. **Unlock:** about 1.6k fewer lines and less surface for the protocol in item 1. If AI comes back, it belongs behind the Agent Sync/MCP path, not a provider-key tab.

## 2. Design System & UI Consistency

- **A second accent color outside the tokens.** `--pd-accent` is `#4f9eff`, but `#0c8ce9` (Figma blue) is hardcoded 21× across `content.css` (6), `layers-panel.ts` (5), `panel.css` (4), `sections.css` (2, incl. `accent-color` L504), `tokens.css`, `options.css` and `popup.css`. Decide which one is the brand accent. Then add `--pd-selection` (overlay/selection blue) next to `--pd-accent` and replace the literals.
- **Missing warning/danger tokens.** `#f66` (`sections.css` L533–534) duplicates `--pd-danger`. The amber warning is written three different ways (`#e8a33d`, `#f59e0b`, `#ff9500`) across `panel.css`, `sections.css` and `agent-sync.css`. Add `--pd-warning` and use it everywhere.
- These are fine to leave as literals: the checkerboard and white handle colors in `controls.css` (L355–1088) and the runtime `style={{ background }}` values in `ColorPicker.tsx`. They show user data or are fixed parts of the picker's look.

## 3. Status of Previous Flags

- N/A: this is the first run, so there was no previous report.
- Closed by #155: panel→worker dropped messages (`APPLY_STYLES`, `REMOVE_AUTO_LAYOUT`), stale frame ID across tabs, and the hung `SAVE_EDITS`/`LOAD_EDITS` response channels.

## 4. Suggested Action/Execution Plan

```bash
claude -p "In src/shared/messages.ts split Message into PanelToContent/ContentToPanel/WorkerOnly unions; in src/background/service-worker.ts relay all PanelToContent generically, add a default assertNever(message) exhaustiveness check, and replace every 'as Message' with 'satisfies Message'. Run npm run typecheck && npm run build."
```
