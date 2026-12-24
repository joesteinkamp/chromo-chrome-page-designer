import { defineConfig } from "vite";
import { resolve } from "path";

/** The design system docs. Not part of the extension: `npm run docs`. */
export default defineConfig({
  root: resolve(__dirname, "docs-site"),
  base: "./",
  resolve: { alias: { "@shared": resolve(__dirname, "src/shared") } },
  server: { port: 5199 },
  build: {
    outDir: resolve(__dirname, "docs-dist"),
    emptyOutDir: true,
    target: "chrome120",
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      // Astryx marks its files "use client", which means nothing here.
      onwarn: (w, log) => { if (w.code !== "MODULE_LEVEL_DIRECTIVE" && !/sourcemap/i.test(w.message)) log(w); },
      input: ["index.html", "frame.html", "overlay.html", "before.html"].map((f) => resolve(__dirname, "docs-site", f)),
    },
  },
});
