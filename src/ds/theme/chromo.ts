/**
 * The Chromo theme: Astryx, tuned for a dense design tool.
 *
 * Every value below is [light, dark]. Run `npm run theme` after editing. It
 * rebuilds chromo.css and chromo.js, and the tokens drawn on web pages.
 */
import { defineTheme } from "@astryxdesign/core/theme";

export const chromoTheme = defineTheme({
  name: "chromo",

  // Body text is 12px and everything else steps from it: 10, 11, 12, 13, 15, 16.
  typography: {
    scale: { base: 12, ratio: 1.1 },
    body: { fallbacks: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", sans-serif' },
    heading: { fallbacks: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", sans-serif' },
    code: { fallbacks: '"SF Mono", "Fira Code", "Cascadia Code", ui-monospace, monospace' },
  },

  // 3px inside controls, 6px on controls, 9px on cards and menus.
  radius: { base: 4, multiplier: 0.75 },
  motion: { fast: 120, medium: 200, slow: 320, ratio: 0.75 },

  tokens: {
    // Accent. The fill holds white text at 4.5:1 or more in both modes.
    "--color-accent": ["#0B6BCB", "#1F6FD6"],
    "--color-on-accent": ["#FFFFFF", "#FFFFFF"],
    "--color-accent-muted": ["#0B6BCB1F", "#4F9EFF2E"],
    "--color-text-accent": ["#0A5FB4", "#7DB8FF"],
    "--color-icon-accent": ["#0B6BCB", "#4F9EFF"],
    "--focus-outline-color": "var(--color-icon-accent)",
    "--focus-outline-offset": "1px",

    // Surfaces: neutral grays, so the page being designed keeps its colors.
    "--color-background-body": ["#FFFFFF", "#1E1E1E"],
    "--color-background-surface": ["#FFFFFF", "#1E1E1E"],
    "--color-background-card": ["#F6F6F7", "#2A2A2A"],
    "--color-background-popover": ["#FFFFFF", "#2C2C2C"],
    "--color-background-muted": ["#0000000A", "#FFFFFF0F"],
    "--color-neutral": ["#00000012", "#FFFFFF1A"],
    "--color-overlay-hover": ["#0000000D", "#FFFFFF14"],
    "--color-overlay-pressed": ["#0000001A", "#FFFFFF24"],
    "--color-track": ["#B8B8BC", "#5C5C5C"],

    // Text
    "--color-text-primary": ["#1A1A1A", "#E6E6E6"],
    "--color-text-secondary": ["#5C5C60", "#A8A8A8"],
    "--color-text-disabled": ["#9A9A9E", "#767676"],
    "--color-icon-primary": ["#1A1A1A", "#E6E6E6"],
    "--color-icon-secondary": ["#5C5C60", "#A8A8A8"],
    "--color-icon-disabled": ["#9A9A9E", "#767676"],

    // Lines
    "--color-border": ["#E4E4E7", "#3A3A3A"],
    "--color-border-emphasized": ["#CFCFD4", "#4A4A4A"],
    "--color-border-control": ["#8C8C92", "#707070"],

    // Status
    "--color-success": ["#13803A", "#1D7A3E"],
    "--color-success-muted": ["#13803A1F", "#34C75929"],
    "--color-on-success": ["#FFFFFF", "#FFFFFF"],
    "--color-text-success": ["#0F6B30", "#7DDC95"],
    "--color-icon-success": ["#13803A", "#34C759"],
    "--color-error": ["#C9302A", "#C9302A"],
    "--color-error-muted": ["#C9302A1F", "#FF453A29"],
    "--color-on-error": ["#FFFFFF", "#FFFFFF"],
    "--color-text-error": ["#B3261E", "#FF9D96"],
    "--color-icon-error": ["#C9302A", "#FF6B61"],
    "--color-warning": ["#FFB340", "#FFB340"],
    "--color-warning-muted": ["#FFB34033", "#FFB34024"],
    "--color-on-warning": ["#1E1E1E", "#1E1E1E"],
    "--color-text-warning": ["#7A4B00", "#FFC670"],
    "--color-icon-warning": ["#A86400", "#FFB340"],
    "--color-info": ["#0B6BCB", "#1F6FD6"],
    "--color-info-muted": ["#0B6BCB1F", "#4F9EFF2E"],
    "--color-text-info": ["#0A5FB4", "#7DB8FF"],

    // 24px in the inspector, 28px in panels and dialogs.
    "--size-element-sm": "24px",
    "--size-element-md": "28px",
    "--size-element-lg": "32px",
  },

  components: {
    button: { base: { fontWeight: "var(--font-weight-medium)" } },
  },
});
