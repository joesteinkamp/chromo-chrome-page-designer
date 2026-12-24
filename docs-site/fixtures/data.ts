/** Made-up project data for the stories, in the extension's own types. */
import type { AgentInfo, PermissionAsk, ProjectInfo, Thread, Turn, TurnFile, VariantSet, WorkspaceInfo } from "../../companion/src/protocol";
import type { CommentAnchor, CommentThread } from "../../companion/src/comments-model";
import type { CommentsView, HelperState, Picked } from "../../src/shared/app";
import type { PageSnapshot } from "../../src/shared/snapshot";
import type { Change, ElementData, PageToken } from "../../src/shared/types";
import type { Mock } from "../chrome-mock";
import recorded from "./recorded.json";

const rec = recorded as unknown as { picked: Record<"heading" | "button" | "image" | "hero" | "card" | "grid" | "sticker" | "paragraph", Picked>; tokens: PageToken[]; pages: Record<"/" | "/care", PageSnapshot> };
export const picked = rec.picked;
export const tokens = rec.tokens;
export const pages = rec.pages;
export const element = (k: keyof typeof picked, more: Partial<ElementData> = {}): ElementData => ({ ...structuredClone(picked[k].data), componentInfo: undefined, ...more });
export const SITE = "http://localhost:3000";
export const WORK = "http://localhost:3001";

/** What framework detection adds on a React site. */
export const reactInfo: NonNullable<ElementData["componentInfo"]> = {
  framework: "react", componentName: "Button", componentHierarchy: ["App", "HomePage", "Hero", "Button"], sourceFile: "src/components/Button.tsx", sourceLine: 12,
  props: [{ name: "variant", value: "primary", type: "string" }, { name: "label", value: "Shop the twelve", type: "string" }, { name: "columns", value: 2, type: "number" }, { name: "disabled", value: false, type: "boolean" }, { name: "icon", value: null, type: "null" }],
  enumValues: { variant: ["primary", "secondary", "ghost"] },
};

const base = { selector: "main > .hero h1", timestamp: Date.now() - 4 * 60_000 };
export const changes: Change[] = [
  { ...base, id: "c1", type: "style", property: "font-size", from: "48px", to: "56px", description: "Font size 48px → 56px" },
  { ...base, id: "c2", type: "style", property: "color", from: "rgb(18, 64, 42)", to: "#1f6b45", description: "Text color → #1f6b45", matchedToken: "--leaf" },
  { ...base, id: "c3", type: "text", from: "Plants that forgive you", to: "Plants that forgive", description: "Text changed" },
  { ...base, id: "c4", selector: ".btn-primary", type: "style", property: "padding", from: "12px 20px", to: "16px 24px", description: "Padding 12px 20px → 16px 24px", tailwindRemove: "p-3", tailwindAdd: "p-4", viewport: 375 },
  { ...base, id: "c5", selector: ".btn-primary", type: "prop", framework: "react", componentName: "Button", propName: "variant", from: "primary", fromType: "string", to: "ghost", toType: "string", description: "Button variant primary → ghost" },
  { ...base, id: "c6", selector: ".btn-primary", type: "comment", number: 1, text: "Use the shared menu button here", description: "Comment 1" },
  { ...base, id: "c7", selector: ".card:nth-of-type(1)", type: "move", fromParent: ".cards", fromIndex: 0, toParent: ".cards", toIndex: 2, description: "Moved in .cards from 1 to 3" },
  { ...base, id: "c8", selector: ".card:nth-of-type(1)", type: "resize", from: { width: "374px", height: "223px" }, to: { width: "400px", height: "240px" }, description: "Resized to 400 × 240" },
  { ...base, id: "c9", selector: ".card:nth-of-type(2)", type: "duplicate", cloneSelector: ".card:nth-of-type(3)", description: "Duplicated" },
  { ...base, id: "c10", selector: ".card:nth-of-type(2)", type: "wrap", wrapperSelector: ".card-wrap", description: "Added a container" },
  { ...base, id: "c11", selector: ".sticker", type: "hide", previousDisplay: "block", description: "Hidden" },
  { ...base, id: "c12", selector: ".kicker", type: "delete", html: "<p>New this week</p>", parentSelector: ".hero-copy", index: 0, description: "Deleted" },
  { ...base, id: "c13", selector: ".hero-art", type: "image", from: "leaf.svg", to: "fern.png", description: "Image replaced" },
  { ...base, id: "c14", selector: ":root", type: "token", name: "--leaf", from: "#1f6b45", to: "#28845a", description: "Token --leaf → #28845a" },
];

const MODELS = [{ id: "large", name: "Large", efforts: ["low", "medium", "high"] }, { id: "fast", name: "Fast" }];
export const agent = (id: string, name: string, state: AgentInfo["state"], more: Partial<AgentInfo> = {}): AgentInfo => ({ id, kind: id, name, state, modes: ["supervised", "acceptEdits", "auto", "full"], models: MODELS, canAddAccount: false, ...more });
export const agents: AgentInfo[] = [
  agent("claude", "Claude Code", "ready", { version: "2.1.0", canAddAccount: true }),
  agent("codex", "Codex", "needs-sign-in", { version: "0.180.0", loginCommand: "codex login", docs: "https://example.com/docs" }),
  agent("cursor", "Cursor", "outdated", { version: "1.2.0", minVersion: "1.4.0", updateCommand: "cursor-agent update", docs: "https://example.com/docs" }),
  agent("grok", "Grok Build", "not-installed", { installCommand: "npm install -g grok-build", docs: "https://example.com/docs" }),
  agent("custom-1", "House agent", "unknown", { kind: "acp", custom: true, models: [], modes: ["supervised"] }),
];

const space = (id: string, kind: WorkspaceInfo["kind"], url: string, more: Partial<WorkspaceInfo["server"]> = {}): WorkspaceInfo => ({ id, kind, label: kind === "checkout" ? "Before" : "After", path: `/projects/fernhouse${kind === "checkout" ? "" : "/.chromo/after"}`, server: { status: "running", url, owned: true, ...more } });
export const project = (more: Partial<ProjectInfo> = {}): ProjectInfo => ({ name: "fernhouse", path: "/projects/fernhouse", isGit: true, devCommand: "npm run dev", needsConsent: false, envFiles: [], mode: "worktree", workspaces: [space("checkout", "checkout", SITE), space("after", "after", WORK)], active: "after", canvases: ["design/home.canvas.json", "design/checkout.canvas.json"], remote: null, identity: "Sam", leftovers: [], managed: true, ...more });
export const idle = (more: Partial<ProjectInfo> = {}) => project({ mode: "none", workspaces: [], active: "", ...more });
export const brokenServer = (status: "starting" | "failed") => project({ workspaces: [space("checkout", "checkout", SITE), space("after", "after", WORK, { status, error: status === "failed" ? "Port 3001 is already in use." : undefined })] });

export const files: TurnFile[] = [{ path: "src/pages/Home.tsx", status: "modified", sensitive: false }];
export const patch = `diff --git a/src/pages/Home.tsx b/src/pages/Home.tsx
--- a/src/pages/Home.tsx
+++ b/src/pages/Home.tsx
@@ -8,7 +8,7 @@ export function Home() {
   return (
     <Hero>
-      <Button variant="primary">Shop the twelve</Button>
+      <Button variant="primary" size="lg">Shop the twelve</Button>
       <Link to="/care">Read the care guide</Link>
     </Hero>
   );
`;
export const manyFiles: TurnFile[] = [...files, { path: "src/components/Price.tsx", status: "added", sensitive: false }, { path: "src/old/Banner.tsx", status: "deleted", sensitive: false }, { path: "vite.config.ts", status: "modified", sensitive: true }];
export const manyPatch = `${patch}diff --git a/src/components/Price.tsx b/src/components/Price.tsx
--- /dev/null
+++ b/src/components/Price.tsx
@@ -0,0 +1,3 @@
+export const Price = ({ value }: { value: number }) => (
+  <span className="price">£{value}</span>
+);
diff --git a/src/old/Banner.tsx b/src/old/Banner.tsx
--- a/src/old/Banner.tsx
+++ /dev/null
@@ -1,2 +0,0 @@
-export const Banner = () => null;
-// unused
`;
export const turn = (more: Partial<Turn> = {}): Turn => ({ id: "t1", prompt: "Make the main button larger", agent: "Claude Code", text: "The hero button now uses the large size from your Button component.", tools: [{ id: "a", title: "Read src/pages/Home.tsx", status: "done" }, { id: "b", title: "Edit src/pages/Home.tsx", status: "done" }], status: "done", files, patch, workspace: "after", ...more });
export const thread = (turns: Turn[] = [turn()], more: Partial<Thread> = {}): Thread => ({ id: "th1", title: "Make the main button larger", agent: "claude", mode: "acceptEdits", turns, ...more });
export const ask: PermissionAsk = { id: "p1", thread: "th1", title: "Claude Code wants to run a command", detail: "npm install date-fns", options: [{ id: "yes", label: "Allow once", allow: true }, { id: "no", label: "Don't allow", allow: false }] };
export const variants = (states: Array<VariantSet["variants"][number]["status"]>, more: Partial<VariantSet> = {}): VariantSet => ({ id: "v1", mode: "servers", route: "/", prompt: "Try a bolder hero", variants: states.map((status, i) => ({ id: "abc"[i], label: `Variant ${"ABC"[i]}`, agent: ["Claude Code", "Codex", "Cursor"][i], status, url: `http://localhost:310${i}`, error: status === "failed" ? "The agent stopped before it changed any file." : undefined, files: [] })), ...more });

const print = (k: keyof typeof picked) => { const d = picked[k].data; return { tag: d.tag, text: { heading: "Plants that forgive you", button: "Shop the twelve", card: "Snake plant Water it once a month. £24" }[k as "heading"] ?? "", classes: d.classes }; };
export const anchor = (k: "heading" | "button" | "card" | "image", more: Partial<CommentAnchor> = {}): CommentAnchor => ({ path: "/", viewport: { width: 1280, height: 800 }, offset: { x: 0.5, y: 0.5 }, selector: picked[k].data.selector, fingerprint: print(k), ...more });
const msg = (id: string, author: string, text: string, at = "2026-01-15T10:30:00Z") => ({ id, author, text, at });
export const comments: CommentThread[] = [
  { id: "k1", anchor: anchor("heading"), resolved: false, messages: [msg("k1", "Priya", "Can this be two lines on a phone?"), msg("k1b", "Sam", "Yes. I'll try a smaller size first.", "2026-01-15T11:05:00Z")] },
  { id: "k2", anchor: anchor("button", { offset: { x: 0.9, y: 0.5 } }), resolved: false, messages: [msg("k2", "Sam", "This should say how many are in stock.")] },
  { id: "k3", anchor: anchor("card", { offset: { x: 0.2, y: 0.2 } }), resolved: true, resolvedRef: "Kept in 4f2c1ab", messages: [msg("k3", "Priya", "Prices need a pound sign.")] },
  { id: "k4", anchor: { path: "/", viewport: { width: 1440, height: 900 }, offset: { x: 0.8, y: 0.2 }, canvas: { file: "design/home.canvas.json", node: "basket" } }, resolved: false, messages: [msg("k4", "Priya", "Where does the discount code go?")] },
];
export const view = (more: Partial<CommentsView> = {}): CommentsView => ({ scope: SITE, threads: comments, me: "Sam", site: null, unsent: 0, canSync: true, ...more });

export const helper = (more: Partial<HelperState> = {}): HelperState => ({ state: "ready", projects: [{ name: "fernhouse", path: "/projects/fernhouse", running: true }, { name: "studio-site", path: "/projects/studio-site" }, { name: "old-shop", path: "/projects/old-shop", missing: true }], ...more });

/** Answers for a computer with the helper set up and one project open. */
export function connected(m: Mock, p: ProjectInfo = project()): void {
  const status = { state: "connected" as const, name: p.name, path: p.path, projects: [{ name: p.name, path: p.path }] };
  Object.assign(m.app, {
    "companion.status": status, "helper.status": helper(), "helper.start": status, "tab.working": m.tab && { id: 1, url: m.tab.url },
    "before.info": { status: p.mode === "worktree" ? "ready" : "off" }, "before.show": { status: "ready" },
    "comments.view": view(), "pages.pick": null, "pages.tokens": tokens, "site.check": null, "comments.reveal": { found: true },
    "comments.export": { text: "{}", name: "comments.json" }, "comments.import": { added: 2 },
    "pages.capture": ({ url }: { url: string }) => ({ snapshot: { ...(/care/.test(url) ? pages["/care"] : pages["/"]), url } }),
  });
  Object.assign(m.rpc, {
    "project.info": p, "chat.threads": [], "variants.list": [], "agents.list": agents, "project.routes": ["/", "/care", "/visit", "/basket", "/account"],
    "workspace.diff": { files: manyFiles, patch: manyPatch }, "workspace.keep": { ok: true, files: ["src/pages/Home.tsx"] }, "workspace.discard": p, "workspace.start": p, "server.restart": p,
    "chat.send": () => { throw new Error("These are the docs, so there is no agent to answer."); },
    "variants.create": () => { throw new Error("These are the docs, so there is no agent to answer."); },
  });
}
/** A computer with nothing set up yet. */
export function alone(m: Mock, more: { helper?: HelperState; status?: object } = {}): void {
  Object.assign(m.app, { "companion.status": { state: "unpaired", projects: [], ...more.status }, "helper.status": more.helper ?? { state: "missing", projects: [] }, "comments.view": view({ canSync: false }), "before.info": { status: "off" } });
}
