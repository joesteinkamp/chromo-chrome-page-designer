/**
 * Framework detection and component introspection.
 *
 * Content scripts run in Chrome's isolated world and cannot access
 * JS properties set by page scripts (React fibers, Vue instances, etc).
 *
 * Detection is performed by a companion script (main-world-bridge.ts)
 * that runs in the page's main world (registered via manifest.json).
 * Communication uses synchronous custom DOM events — dispatchEvent
 * blocks until all listeners complete, so results are available
 * immediately after dispatch.
 */

import { firstAppFrame, pathFromModuleUrl } from "../shared/sourcemap";

export interface ComponentProp {
  name: string;
  value: string | number | boolean | null;
  type: "string" | "number" | "boolean" | "null";
}

export interface ComponentInfo {
  /** Angular and Astro give names and source places, but no editable props */
  framework: "react" | "vue" | "svelte" | "angular" | "astro" | null;
  /** Nearest component name (e.g. "HeroSection", "Button") */
  componentName: string | null;
  /** Component hierarchy from nearest to root (e.g. ["Button", "Header", "App"]) */
  componentHierarchy: string[];
  /** Source file location if available (dev mode only) */
  sourceFile: string | null;
  /** Source line number if available */
  sourceLine: number | null;
  /** Compiled location still to be mapped to source (React 19) */
  sourceFrame?: { url: string; line: number; column: number };
  /** Editable primitive props from the nearest component */
  props?: ComponentProp[];
  /** Possible enum values for string props */
  enumValues?: Record<string, string[]>;
}

/** Detect which framework (if any) rendered this element */
export function detectFramework(element: Element): ComponentInfo["framework"] {
  const info = extractComponentInfo(element);
  return info.framework;
}

/** Extract component info from a DOM element via main world bridge */
export function extractComponentInfo(element: Element): ComponentInfo {
  const empty: ComponentInfo = {
    framework: null,
    componentName: null,
    componentHierarchy: [],
    sourceFile: null,
    sourceLine: null,
  };

  try {
    // Tag the element, then dispatch event for main world bridge to find it.
    // dispatchEvent is synchronous — the main world listener runs and sets
    // data-pd-detect-result before we continue.
    element.setAttribute("data-pd-detect", "");
    document.documentElement.dispatchEvent(new CustomEvent("__pd-detect"));

    // Read the result
    const resultJson = element.getAttribute("data-pd-detect-result");
    element.removeAttribute("data-pd-detect");
    element.removeAttribute("data-pd-detect-result");

    if (!resultJson) return empty;

    const result = JSON.parse(resultJson);
    const frame = !result.sourceFile && result.sourceStack ? firstAppFrame(result.sourceStack) : null;
    return {
      framework: result.framework || null,
      componentName: result.componentName || null,
      componentHierarchy: result.componentHierarchy || [],
      sourceFile: result.sourceFile || (frame ? pathFromModuleUrl(frame.url) : null),
      // The compiled line is misleading, so leave it out until it is mapped.
      sourceLine: result.sourceLine || null,
      sourceFrame: frame ?? undefined,
      props: result.props && result.props.length > 0 ? result.props : undefined,
      enumValues: result.enumValues && Object.keys(result.enumValues).length > 0 ? result.enumValues : undefined,
    };
  } catch {
    element.removeAttribute("data-pd-detect");
    element.removeAttribute("data-pd-detect-result");
    return empty;
  }
}

/**
 * Apply a prop change to a React component via main world bridge.
 * @deprecated Use applyComponentProp instead for framework-agnostic prop changes.
 */
export function applyReactProp(
  element: Element,
  componentName: string,
  propName: string,
  propValue: string | number | boolean | null,
  propType: "string" | "number" | "boolean" | "null",
): boolean {
  return applyComponentProp(element, "react", componentName, propName, propValue, propType);
}

/**
 * Apply a prop change to a component via main world bridge.
 * Supports React, Vue (2/3), and Svelte (4) frameworks.
 */
export function applyComponentProp(
  element: Element,
  framework: "react" | "vue" | "svelte",
  componentName: string,
  propName: string,
  propValue: string | number | boolean | null,
  propType: "string" | "number" | "boolean" | "null",
): boolean {
  const attrs = [
    "data-pd-apply",
    "data-pd-apply-framework",
    "data-pd-apply-component",
    "data-pd-apply-prop",
    "data-pd-apply-value",
  ];
  try {
    let coerced: any = propValue;
    if (propType === "number") coerced = Number(propValue);
    else if (propType === "boolean") coerced = Boolean(propValue);
    else if (propType === "null") coerced = null;

    element.setAttribute("data-pd-apply", "");
    element.setAttribute("data-pd-apply-framework", framework);
    element.setAttribute("data-pd-apply-component", componentName);
    element.setAttribute("data-pd-apply-prop", propName);
    element.setAttribute("data-pd-apply-value", JSON.stringify(coerced));

    document.documentElement.dispatchEvent(new CustomEvent("__pd-apply-prop"));

    for (const attr of attrs) element.removeAttribute(attr);
    return true;
  } catch {
    for (const attr of attrs) element.removeAttribute(attr);
    return false;
  }
}
