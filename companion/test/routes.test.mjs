import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { projectRoutes } from "../dist/routes.js";
const make = async (t, deps, list) => {
  const d = await mkdtemp(path.join(tmpdir(), "chromo-r-")); t.after(() => rm(d, { recursive: true, force: true }));
  await writeFile(path.join(d, "package.json"), JSON.stringify({ name: "x", dependencies: Object.fromEntries(deps.map((k) => [k, "1"])) }));
  for (const f of list) { await mkdir(path.dirname(path.join(d, f)), { recursive: true }); await writeFile(path.join(d, f), ""); }
  return projectRoutes(d);
};
const cases = {
  "Next app and pages": [["next"], ["app/page.tsx", "app/(shop)/cart/page.tsx", "app/@modal/x/layout.tsx", "app/blog/[slug]/page.tsx", "app/api/a/route.ts", "pages/about.tsx", "pages/_app.tsx", "pages/api/z.ts"], ["/", "/about", "/blog/[slug]", "/cart"]],
  SvelteKit: [["@sveltejs/kit"], ["src/routes/+page.svelte", "src/routes/(app)/me/+page.svelte", "src/routes/+layout.svelte"], ["/", "/me"]],
  Nuxt: [["nuxt"], ["pages/index.vue", "pages/shop/index.vue", "pages/shop/[id].vue"], ["/", "/shop", "/shop/[id]"]],
  Astro: [["astro"], ["src/pages/index.astro", "src/pages/post/a.md", "src/pages/rss.ts"], ["/", "/post/a"]],
  "React Router": [["react-router"], ["app/routes/_index.tsx", "app/routes/shop.cart.tsx", "app/routes/_auth.login.tsx"], ["/", "/login", "/shop/cart"]],
  TanStack: [["@tanstack/react-router"], ["src/routes/__root.tsx", "src/routes/index.tsx", "src/routes/posts/$id.tsx"], ["/", "/posts/$id"]],
};
for (const [name, [deps, files, want]] of Object.entries(cases)) test(`routes: ${name}`, async (t) => assert.deepEqual(await make(t, deps, files), want));
