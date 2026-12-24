/** Serves a plain folder of files for projects with no dev command. */
import { createServer, type Server } from "node:http";
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".gif": "image/gif", ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".txt": "text/plain; charset=utf-8", ".mp4": "video/mp4", ".wasm": "application/wasm",
};

export async function serveFolder(folder: string, port: number): Promise<Server> {
  const root = await realpath(folder);
  const server = createServer(async (req, res) => {
    const host = (req.headers.host ?? "").replace(/:\d+$/, "");
    if (host !== "localhost" && host !== "127.0.0.1") { res.writeHead(403).end(); return; }
    try {
      const name = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
      let file = path.join(root, name);
      if (await stat(file).then((s) => s.isDirectory(), () => false)) file = path.join(file, "index.html");
      if (!path.extname(file) && !(await stat(file).catch(() => null))) file += ".html";
      const real = await realpath(file);
      // Symlinks out of the folder and dotfiles (.env, .git) stay private.
      const rel = path.relative(root, real);
      if (rel.startsWith("..") || path.isAbsolute(rel) || rel.split(path.sep).some((s) => s.startsWith("."))) throw new Error("outside");
      const body = await readFile(real);
      res.writeHead(200, { "content-type": TYPES[path.extname(real).toLowerCase()] ?? "application/octet-stream", "cache-control": "no-store" }).end(body);
    } catch { res.writeHead(404, { "content-type": "text/plain" }).end("Not found"); }
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolve); });
  return server;
}
