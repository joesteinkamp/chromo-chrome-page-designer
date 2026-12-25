/** Walking stylesheets through @layer and other grouping rules, and colors. */

/**
 * Every style rule that applies now, however deeply grouped. With `all`, rules
 * behind conditions that do not match are included too.
 */
export function walkRules(rules: CSSRuleList, visit: (rule: any) => void, all = false): void {
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i] as any;
    visit(rule);
    if (rule.styleSheet) {
      try { walkRules(rule.styleSheet.cssRules, visit, all); } catch { /* cross-origin import */ }
      continue;
    }
    if (!rule.cssRules) continue;
    if (!all && rule.conditionText !== undefined) {
      try {
        if (typeof CSSMediaRule !== "undefined" && rule instanceof CSSMediaRule) {
          if (!window.matchMedia(rule.conditionText).matches) continue;
        } else if (typeof CSSSupportsRule !== "undefined" && rule instanceof CSSSupportsRule) {
          if (typeof CSS !== "undefined" && CSS.supports && !CSS.supports(rule.conditionText)) continue;
        }
      } catch { /* unparsable condition */ }
    }
    walkRules(rule.cssRules, visit, all);
  }
}

/** `:root`, `html` or `:host`, alone or in a list like `:root, :host`. */
export function isRootSelector(selector: string): boolean {
  return selector.split(",").some((part) => /^(:root|html|:host)$/.test(part.trim()));
}

/** Names of custom properties set on the root by any readable stylesheet. */
export function rootPropertyNames(): Set<string> {
  const names = new Set<string>();
  try {
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        walkRules(sheet.cssRules, (rule) => {
          if (!rule.selectorText || !isRootSelector(rule.selectorText)) return;
          for (let k = 0; k < rule.style.length; k++) {
            if (rule.style[k].startsWith("--")) names.add(rule.style[k]);
          }
        });
      } catch { /* cross-origin stylesheet */ }
    }
  } catch { /* security restriction */ }
  return names;
}

let pen: CanvasRenderingContext2D | null = null;

/**
 * Any CSS color as sRGB "rgb()" / "rgba()". Computed styles keep oklch() and
 * friends as written, so paint a pixel and read it back.
 */
export function toRgb(color: string): string | null {
  try {
    if (!CSS.supports("color", color) || /var\(|currentcolor/i.test(color)) return null;
    if (!pen) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      pen = canvas.getContext("2d", { willReadFrequently: true });
    }
    if (!pen) return null;
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = "#000";
    pen.fillStyle = color;
    pen.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
    return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${Math.round((a / 255) * 100) / 100})`;
  } catch {
    return null;
  }
}
