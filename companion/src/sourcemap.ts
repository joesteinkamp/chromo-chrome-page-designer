/**
 * Turns a compiled stack frame into a place in the project's own source, using
 * the source maps the dev server left on disk. Frames come from a web page, so
 * nothing outside the workspace is ever opened.
 */
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WINDOWS } from "./exec.js";

export interface SourceMap {
  sources?: string[];
  sourceRoot?: string;
  mappings?: string;
  sections?: Array<{ offset: { line: number; column: number }; map: SourceMap }>;
}
export interface Frame { url: string; line: number; column: number }
/** `line` is null when the file is certain but only a compiled line is known. */
export interface Place { file: string; line: number | null }

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const SOURCE = /\.([cm]?[jt]sx?|vue|svelte|astro|mdx)$/;
const SCRIPT = /\.[cm]?js$/;
const BUILT = /(^|\/)(\.next|\.nuxt|\.svelte-kit|\.output|\.vite|dist|build|out)\//;
const MAX_FILE = 30_000_000;

/** Original position for a 1-based line / 1-based column, or null. */
export function originalPosition(map: SourceMap, line: number, column: number): { source: string; line: number } | null {
  const l = line - 1, c = column - 1;
  if (map.sections) {
    let best: (typeof map.sections)[number] | null = null;
    for (const s of map.sections) {
      if (s.offset.line < l || (s.offset.line === l && s.offset.column <= c)) best = s;
      else break;
    }
    if (!best) return null;
    return originalPosition(best.map, line - best.offset.line, best.offset.line === l ? column - best.offset.column : column);
  }
  if (!map.mappings || !map.sources) return null;
  let src = 0, srcLine = 0;
  let hit: { source: number; line: number } | null = null;
  const lines = map.mappings.split(";");
  for (let i = 0; i <= l && i < lines.length; i++) {
    let genCol = 0;
    if (!lines[i]) continue;
    for (const seg of lines[i].split(",")) {
      const v = decodeVlq(seg);
      genCol += v[0];
      if (v.length >= 4) {
        src += v[1];
        srcLine += v[2];
        if (i === l && (genCol <= c || !hit)) hit = { source: src, line: srcLine };
      }
    }
  }
  // A line with no mappings has no known origin; do not borrow an earlier one.
  const source = hit && map.sources[hit.source];
  return source ? { source: (map.sourceRoot ? map.sourceRoot.replace(/\/?$/, "/") : "") + source, line: hit!.line + 1 } : null;
}

function decodeVlq(s: string): number[] {
  const out: number[] = [];
  let shift = 0, value = 0;
  for (const ch of s) {
    const d = B64.indexOf(ch);
    value += (d & 31) << shift;
    if (d & 32) shift += 5;
    else {
      out.push(value & 1 ? -(value >>> 1) : value >>> 1);
      shift = value = 0;
    }
  }
  return out;
}

/** Strip the leading slash Vite adds before Windows drive letters in `/@fs/C:/...`. */
export const fsPath = (p: string, windows = WINDOWS) => { const f = p.slice(4); return windows && /^\/[a-z]:\//i.test(f) ? f.slice(1) : f; };

/** Make a source hint inside one of `roots` relative, so agents stay in their own copy. */
export function relativeHint(hint: string, roots: string[], windows = WINDOWS): string {
  if (!windows) {
    const root = roots.map((d) => d + path.sep).find((d) => hint.startsWith(d));
    return root ? hint.slice(root.length) : hint;
  }
  const norm = (s: string) => s.replace(/\\/g, "/");
  const h = norm(hint), hl = h.toLowerCase();
  for (const r of roots) {
    const prefix = norm(r).replace(/\/+$/, "") + "/";
    if (hl.startsWith(prefix.toLowerCase())) return h.slice(prefix.length);
  }
  return hint;
}

/** Built output or a bundler's own address: no use as a place to edit. */
export function isBadSourceHint(source: string): boolean {
  return /(^|\/)(\.next|_next|node_modules)\/|(^|\/)static\/chunks\/|\.vite\/deps\/|Server\/file:\/\/|(webpack-internal|turbopack|rsc):|^about:/.test(source);
}

/** The real path of a file inside `root`, or null. Symlinks are followed first. */
async function inside(root: string, file: string): Promise<string | null> {
  try {
    const real = await realpath(file);
    if (!real.startsWith(root + path.sep)) return null;
    const s = await stat(real);
    return s.isFile() && s.size <= MAX_FILE ? real : null;
  } catch { return null; }
}

const relative = (root: string, file: string) => path.relative(root, file).split(path.sep).join("/");
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/** The map a compiled file declares, inline or beside it, and the folder its paths start from. */
async function mapFor(root: string, file: string): Promise<{ map: SourceMap; dir: string } | null> {
  try {
    const refs = [...(await readFile(file, "utf8")).matchAll(/\/\/[#@][ \t]*sourceMappingURL=(\S+)/g)];
    const ref = refs[refs.length - 1]?.[1];
    const data = ref?.match(/^data:application\/json[^,]*;base64,(.*)$/);
    if (data) return { map: JSON.parse(Buffer.from(data[1], "base64").toString("utf8")), dir: path.dirname(file) };
    const named = ref && !/^[a-z][a-z0-9+.-]*:/i.test(ref) ? await inside(root, path.resolve(path.dirname(file), decode(ref))) : null;
    const found = named ?? (await inside(root, `${file}.map`));
    return found ? { map: JSON.parse(await readFile(found, "utf8")), dir: path.dirname(found) } : null;
  } catch { return null; }
}

/** A map's "sources" entry as a file in the workspace. */
async function sourceFile(root: string, dir: string, source: string): Promise<string | null> {
  let p = source.replace(/[?#].*$/, "");
  const bundled = p.match(/^(?:webpack|turbopack):\/\/[^/]*\/(?:\[project\]\/)?(.*)$/);
  let tries: string[];
  if (p.startsWith("file://")) { try { tries = [fileURLToPath(p)]; } catch { return null; } }
  else if (bundled) tries = [path.resolve(root, decode(bundled[1]))];
  else {
    p = decode(p);
    // "/src/x" may be a path on disk or one from the server's root.
    tries = path.isAbsolute(p) ? [p, path.join(root, p)] : [path.resolve(dir, p), path.resolve(root, p)];
  }
  for (const t of tries) {
    const real = await inside(root, t);
    if (!real) continue;
    const rel = relative(root, real);
    if (SOURCE.test(rel) && !isBadSourceHint(rel)) return rel;
  }
  return null;
}

async function throughMap(root: string, file: string, frame: Frame): Promise<Place | null | undefined> {
  const found = await mapFor(root, file);
  if (!found) return undefined; // no map at all
  const pos = originalPosition(found.map, frame.line, frame.column);
  const source = pos && (await sourceFile(root, found.dir, pos.source));
  return source ? { file: source, line: pos!.line } : null;
}

export async function resolveLocalFrame(workspaceRoot: string, frame: Frame): Promise<Place | null> {
  try {
    const root = await realpath(workspaceRoot);
    const url = frame.url.replace(/^(about|rsc):\/\/React\/[^/]+\//, "");

    if (url.startsWith("file://")) {
      const real = await inside(root, fileURLToPath(url.replace(/[?#].*$/, "")));
      if (!real) return null;
      const rel = relative(root, real);
      const compiled = isBadSourceHint(rel) || (SCRIPT.test(rel) && BUILT.test(rel));
      if (compiled || SCRIPT.test(rel)) {
        const mapped = await throughMap(root, real, frame);
        if (mapped !== undefined || compiled) return mapped ?? null;
      }
      return SOURCE.test(rel) ? { file: rel, line: frame.line } : null;
    }

    if (/^https?:/.test(url)) {
      const pathname = decode(new URL(url).pathname);
      const tries = pathname.startsWith("/@fs/") ? [fsPath(pathname)]
        : pathname.startsWith("/_next/") ? [".next", ".next/dev"].map((d) => path.join(root, d, pathname.slice(7)))
          : ["", "dist", "build", "public"].map((d) => path.join(root, d, pathname));
      for (const t of tries) {
        const real = await inside(root, t);
        // Without a map the line is the served file's, not the source's.
        const mapped = real && (await throughMap(root, real, frame));
        if (mapped) return mapped;
      }
      return null;
    }

    if (/^(webpack-internal|rsc):/.test(url)) {
      const name = decode(url.replace(/^webpack-internal:\/{2,}(\([^)]*\)\/)?/, "").replace(/^rsc:\/\/[^/]*\/[^/]*\//, "").replace(/[?#].*$/, ""));
      const file = await sourceFile(root, root, name);
      return file ? { file, line: null } : null;
    }
    return null;
  } catch { return null; }
}
