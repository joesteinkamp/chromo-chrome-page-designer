/** Draws one story: ?page=<page>&story=<story> */
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { DesignSystem } from "../src/ds";
import { byId } from "./catalog";
import { installChrome, type Mock } from "./chrome-mock";
import { stayInFrame } from "./play";
import "./frame.css";

export interface Story {
  /** Set up what the extension would answer */
  mock?: (m: Mock) => void;
  /** The extension page's own address query, such as "site=https://…" */
  query?: string;
  render: () => ReactNode | Promise<ReactNode>;
  /** Steps that bring the screen into this state */
  play?: (m: Mock) => Promise<void>;
}
export type Specimens = Record<string, () => ReactNode>;
export type Screens = Record<string, Record<string, Story>>;

const MODULES: Record<string, () => Promise<{ default: Specimens | Screens }>> = {
  foundations: () => import("./stories/foundations"),
  components: () => import("./stories/components"),
  chromo: () => import("./stories/chromo"),
  controls: () => import("./stories/controls"),
  sections: () => import("./stories/sections"),
  panel: () => import("./stories/panel"),
  agent: () => import("./stories/agent"),
  comments: () => import("./stories/comments"),
  canvas: () => import("./stories/canvas"),
  small: () => import("./stories/small"),
};

const html = document.documentElement;
const done = (state: "ready" | "failed", why = "") => { html.dataset.story = state; html.dataset.why = why; };

async function draw(): Promise<void> {
  const q = new URLSearchParams(location.search), page = byId(q.get("page") ?? ""), id = q.get("story");
  const root = createRoot(document.getElementById("root")!);
  if (!page) { root.render(<DesignSystem><p className="fr-gone">This story moved to another address. <button onClick={() => history.back()}>Go back</button></p></DesignSystem>); done("failed", "no such page"); return; }
  const m = installChrome();
  stayInFrame();
  const mod = (await MODULES[page.module]()).default;
  if (!page.stories) {
    root.render(<DesignSystem><main className="fr-specimen" style={{ minHeight: page.height }}>{(mod as Specimens)[page.id]()}</main></DesignSystem>);
    done("ready");
    return;
  }
  const story = (mod as Screens)[page.id]?.[id ?? ""];
  if (!story) throw new Error(`No story "${page.id}/${id}"`);
  if (story.query) history.replaceState(null, "", `${location.pathname}?${story.query}`);
  story.mock?.(m);
  root.render(<DesignSystem>{await story.render()}</DesignSystem>);
  await story.play?.(m);
  done("ready");
}
draw().catch((e) => { console.error(e); done("failed", String(e?.message ?? e)); });

// Specimens are as tall as what they hold.
new ResizeObserver(() => { const s = document.querySelector(".fr-specimen"); if (s && window.parent !== window) window.parent.postMessage({ docsHeight: Math.ceil(s.getBoundingClientRect().height) }, location.origin); }).observe(document.getElementById("root")!);
