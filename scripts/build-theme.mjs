/**
 * Rebuilds the theme (`npm run theme`) after an edit to src/ds/theme/chromo.ts.
 *
 * Overlays are drawn on web pages, where Astryx's stylesheet must not go. They
 * get their own copy of the few tokens they need, set only on our elements so
 * a page never sees them.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolveThemeTokens } from "@astryxdesign/core/theme";

execFileSync("npx", ["astryx", "theme", "build", "src/ds/theme/chromo.ts"], { stdio: "inherit" });
const { chromoTheme } = await import("../src/ds/theme/chromo.js");

const FROM_THEME = {
  bg: "--color-background-body",
  "bg-popover": "--color-background-popover",
  "bg-input": "--color-background-muted",
  hover: "--color-overlay-hover",
  border: "--color-border",
  "border-strong": "--color-border-emphasized",
  text: "--color-text-primary",
  "text-dim": "--color-text-secondary",
  "text-disabled": "--color-text-disabled",
  accent: "--color-accent",
  "accent-dim": "--color-accent-muted",
  "accent-text": "--color-text-accent",
  focus: "--color-icon-accent",
  "on-accent": "--color-on-accent",
  success: "--color-success",
  danger: "--color-text-error",
  "danger-dim": "--color-error-muted",
};
/** Drawn over the page itself, so the same in both modes. */
const FIXED = {
  select: "#2f8cff", "select-dim": "#2f8cff14", multi: "#8b5cf6", "multi-dim": "#8b5cf614",
  measure: "#e0380f", margin: "#ff9b6433", "margin-line": "#ff9b6480", "margin-label": "#b3541e",
  padding: "#64c86433", "padding-line": "#64c86480", "padding-label": "#2e7d32",
  "radius-inner": "3px", radius: "6px", "radius-lg": "9px",
  font: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  mono: '"SF Mono", "Fira Code", "Cascadia Code", ui-monospace, monospace',
  ease: "cubic-bezier(0.2, 0, 0, 1)", fast: "120ms",
};
/** [light, dark] */
const PAIRS = {
  shadow: ["0 4px 16px rgba(0, 0, 0, 0.16)", "0 4px 16px rgba(0, 0, 0, 0.5)"],
  "shadow-low": ["0 1px 3px rgba(0, 0, 0, 0.24)", "0 1px 3px rgba(0, 0, 0, 0.4)"],
  "syntax-tag": ["#2563b0", "#7ab8f0"], "syntax-id": ["#8a5a14", "#d7ba7d"],
  "syntax-class": ["#1a7a5e", "#4ec9b0"], "syntax-component": ["#7a35d9", "#b99aff"],
  match: ["#ffb34047", "#ffb3402e"],
};

const tokens = (mode) => {
  const t = resolveThemeTokens(chromoTheme, { mode });
  return Object.entries(FROM_THEME).map(([k, v]) => {
    const value = t[v] ?? t[/var\((--[\w-]+)/.exec(t[v] ?? "")?.[1]];
    if (!value || value.includes("var(")) throw new Error(`No value for ${v}`);
    return [k, value];
  }).concat(Object.entries(PAIRS).map(([k, v]) => [k, v[mode === "dark" ? 1 : 0]]));
};
const block = (list, pad = "  ") => list.map(([k, v]) => `${pad}--__pd-${k}: ${v};`).join("\n");
const OURS = '[class*="__pd-"], [id^="__pd-"]';

writeFileSync(new URL("../src/content/overlay-tokens.css", import.meta.url), `/* Made by scripts/build-theme.mjs from the Chromo theme. Do not edit. */
${OURS} {
${block(Object.entries(FIXED))}
${block(tokens("dark"))}
}
@media (prefers-color-scheme: light) {
  ${OURS} {
${block(tokens("light"), "    ")}
  }
}
`);
