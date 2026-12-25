/** Page addresses from a project's route files, plus its sitemap. */
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { readProjectConfig } from "./config.js";

const EXT = /\.(tsx?|jsx?|mdx?|vue|svelte|astro|html)$/;
const SKIP = new Set(["node_modules", ".git", "dist", "build", ".next", ".nuxt", ".svelte-kit", "coverage"]);

async function files(dir: string, depth = 0): Promise<string[]> {
  if (depth > 12) return [];
  const list = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const out: string[] = [];
  for (const e of list) {
    if (SKIP.has(e.name) || e.isSymbolicLink()) continue;
    if (e.isDirectory()) out.push(...(await files(path.join(dir, e.name), depth + 1)).map((f) => `${e.name}/${f}`));
    else if (EXT.test(e.name)) out.push(e.name);
  }
  return out;
}

type Rule = { dirs: string[]; when: (deps: Set<string>) => boolean; route: (file: string) => string | null };
const plain = (f: string) => "/" + f.replace(EXT, "").replace(/(^|\/)index$/, "");
const noGroups = (f: string) => f.split("/").filter((p) => !/^\(.*\)$/.test(p) && !p.startsWith("@")).join("/");

const RULES: Rule[] = [
  { dirs: ["app", "src/app"], when: (d) => d.has("next"), route: (f) => (/(^|\/)page\.(tsx?|jsx?|mdx?)$/.test(f) && !/(^|\/)(_|\(\.)/.test(f) ? "/" + noGroups(f).replace(/\/?page\.\w+$/, "") : null) },
  { dirs: ["pages", "src/pages"], when: (d) => d.has("next"), route: (f) => (/^api\/|(^|\/)_/.test(f) ? null : plain(f)) },
  { dirs: ["src/routes"], when: (d) => d.has("@sveltejs/kit"), route: (f) => (/(^|\/)\+page\.svelte$/.test(f) ? "/" + noGroups(f).replace(/\/?\+page\.svelte$/, "") : null) },
  { dirs: ["pages", "app/pages"], when: (d) => d.has("nuxt"), route: plain },
  { dirs: ["src/pages"], when: (d) => d.has("astro"), route: (f) => (/\.(ts|js)$/.test(f) || /(^|\/)_/.test(f) ? null : plain(f)) },
  // React Router / Remix flat routes: a.b.tsx is /a/b, _index is the folder itself, _x adds no segment.
  { dirs: ["app/routes"], when: (d) => d.has("@remix-run/react") || d.has("react-router"), route: (f) => "/" + f.replace(EXT, "").replace(/\/route$/, "").split(/[./]/).filter((p) => p !== "_index" && !p.startsWith("_")).map((p) => p.replace(/_$/, "")).join("/") },
  // TanStack Router
  { dirs: ["src/routes", "app/routes"], when: (d) => d.has("@tanstack/react-router"), route: (f) => (/(^|\/)(__root|-)/.test(f) ? null : "/" + f.replace(EXT, "").replace(/\.lazy$/, "").split(/[./]/).filter((p) => p !== "index" && p !== "route" && !p.startsWith("_") && !/^\(.*\)$/.test(p)).join("/")) },
];

export async function projectRoutes(project: string, base?: string): Promise<string[]> {
  const pkg = await readFile(path.join(project, "package.json"), "utf8").then(JSON.parse, () => ({}));
  const deps = new Set(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }));
  const found = new Set<string>();
  for (const r of RULES) {
    if (!r.when(deps)) continue;
    for (const dir of r.dirs) for (const f of await files(path.join(project, dir))) { const x = r.route(f); if (x !== null) found.add(x); }
  }
  if (!found.size && !pkg.name) for (const f of await files(project)) if (/\.html$/.test(f)) found.add(/(^|\/)index\.html$/.test(f) ? plain(f) : "/" + f);
  for (const r of (await readProjectConfig(project)).config?.routes ?? []) found.add(r);
  if (base) {
    const xml = await fetch(new URL("/sitemap.xml", base), { signal: AbortSignal.timeout(2500), redirect: "error" }).then((r) => (r.ok ? r.text() : ""), () => "");
    for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) { try { found.add(new URL(m[1]).pathname); } catch { /* not an address */ } }
  }
  // A route with parameters needs a real value, so the canvas asks for one.
  return [...found].map((r) => r.replace(/(.)\/+$/, "$1") || "/").filter((r, i, a) => a.indexOf(r) === i).sort().slice(0, 500);
}
