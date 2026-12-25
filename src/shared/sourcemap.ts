/**
 * Minimal source-map lookup. React 19 dropped `_debugSource`, leaving only a
 * stack trace that points into the served (compiled) module, so exact source
 * lines need the module's own source map.
 */
export interface SourceMap {
  sources?: string[];
  sourceRoot?: string;
  mappings?: string;
  sections?: Array<{ offset: { line: number; column: number }; map: SourceMap }>;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Original position for a 1-based line / 1-based column, or null. */
export function originalPosition(
  map: SourceMap,
  line: number,
  column: number,
): { source: string; line: number } | null {
  const l = line - 1;
  const c = column - 1;
  if (map.sections) {
    let best: (typeof map.sections)[number] | null = null;
    for (const s of map.sections) {
      if (s.offset.line < l || (s.offset.line === l && s.offset.column <= c)) best = s;
      else break;
    }
    if (!best) return null;
    const sameLine = best.offset.line === l;
    return originalPosition(best.map, line - best.offset.line, sameLine ? column - best.offset.column : column);
  }
  if (!map.mappings || !map.sources) return null;

  let src = 0, srcLine = 0, srcCol = 0;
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
        srcCol += v[3];
        if (i === l && (genCol <= c || !hit)) hit = { source: src, line: srcLine };
      }
    }
  }
  if (!hit) return null;
  const source = map.sources[hit.source];
  return source ? { source: (map.sourceRoot ? map.sourceRoot.replace(/\/?$/, "/") : "") + source, line: hit.line + 1 } : null;
}

function decodeVlq(s: string): number[] {
  const out: number[] = [];
  let shift = 0, value = 0;
  for (const ch of s) {
    const d = B64.indexOf(ch);
    value += (d & 31) << shift;
    if (d & 32) shift += 5;
    else {
      out.push(value & 1 ? -(value >> 1) : value >> 1);
      shift = value = 0;
    }
  }
  return out;
}

/** First frame of a stack that belongs to the app rather than a framework. */
export function firstAppFrame(stack: string): { url: string; line: number; column: number } | null {
  for (const raw of stack.split("\n")) {
    const m = raw.match(/\(?((?:https?|file|webpack-internal|rsc|about):\/\/.*?):(\d+):(\d+)\)?\s*$/);
    if (!m) continue;
    if (/node_modules|\/\.vite\/deps\/|react-dom|jsx-dev-runtime|jsx-runtime|\/next\/dist\/|node_modules_/.test(m[1])) continue;
    if (/jsxDEV|react-stack-top-frame|react_stack_bottom_frame|fakeJSXCallSite/.test(raw)) continue;
    return { url: m[1], line: Number(m[2]), column: Number(m[3]) };
  }
  return null;
}

/** Turn a served module URL into a project-relative path hint. */
export function pathFromModuleUrl(url: string): string {
  let p = url.replace(/^webpack-internal:\/{2,}(\([^)]*\)\/)?/, "").replace(/^rsc:\/\/[^/]*\/[^/]*\//, "");
  try { p = new URL(p).pathname; } catch { /* already a path */ }
  return decodeURIComponent(p.replace(/[?#].*$/, "")).replace(/^\.?\//, "").replace(/^@fs\//, "/");
}

/** Built output or framework internals: no use as a place to edit. */
export function isCompiledChunkPath(file: string): boolean {
  return /(^|\/)(\.next|_next|node_modules|@vite)\/|(?:^|\/)(?:static|dist|build)\/chunks\/|\.vite\/deps\/|^(webpack-internal|turbopack|rsc):|^about:\/\/React\//.test(file);
}

type Frame = { url: string; line: number; column: number };

/**
 * React 19 names Server Component frames by their file on disk
 * ("about://React/Server/file:///…"). When that is a source file, its line is
 * already the real one.
 */
export function sourceFromServerFrame(frame: Frame): { file: string; line: number } | null {
  const url = frame.url.replace(/^(about|rsc):\/\/React\/[^/]+\//, "");
  if (!url.startsWith("file://")) return null;
  let file = url.slice("file://".length).replace(/[?#].*$/, "").replace(/^\/(?=[A-Za-z]:)/, "");
  try { file = decodeURIComponent(file); } catch { /* a literal % */ }
  if (isCompiledChunkPath(file) || !/\.([cm]?[jt]sx?|vue|svelte|astro|mdx)$/.test(file)) return null;
  return { file, line: frame.line };
}

/** What a frame says before any source map: a file, and a line only if exact. */
export function hintFromFrame(frame: Frame): { file: string; line: number | null } | null {
  const server = sourceFromServerFrame(frame);
  if (server) return server;
  // Next's webpack dev build names modules by their source file; the line is compiled.
  const webpack = frame.url.startsWith("webpack-internal:");
  if (!webpack && !/^https?:/.test(frame.url)) return null;
  const file = pathFromModuleUrl(frame.url);
  if (isCompiledChunkPath(file) || (webpack && !/\.([cm]?[jt]sx?|vue|svelte|astro|mdx)$/.test(file))) return null;
  return { file, line: null };
}

const cache = new Map<string, Promise<SourceMap | null>>();

/** Load the source map a script declares. Runs in the page's origin. */
export function loadSourceMap(url: string): Promise<SourceMap | null> {
  let hit = cache.get(url);
  if (!hit) {
    hit = (async () => {
      try {
        const code = await (await fetch(url)).text();
        const refs = [...code.matchAll(/\/\/[#@]\s*sourceMappingURL=(\S+)/g)];
        const ref = refs[refs.length - 1]?.[1];
        if (!ref) return null;
        return (await (await fetch(new URL(ref, url))).json()) as SourceMap;
      } catch {
        return null;
      }
    })();
    if (cache.size > 40) cache.clear();
    cache.set(url, hit);
  }
  return hit;
}

export async function resolveFrame(frame: Frame): Promise<{ file: string; line: number } | null> {
  const server = sourceFromServerFrame(frame);
  if (server) return server;
  if (!/^https?:/.test(frame.url)) return null;
  const map = await loadSourceMap(frame.url);
  const pos = map && originalPosition(map, frame.line, frame.column);
  if (!pos) return null;
  const file = pos.source.includes("/")
    ? pos.source.replace(/^(turbopack|webpack):\/\/\/?(\[project\]\/|_N_E\/)?/, "").replace(/^file:\/\//, "").replace(/^\.\//, "")
    : pathFromModuleUrl(frame.url).replace(/[^/]*$/, "") + pos.source;
  const clean = file.replace(/\?.*$/, "");
  return isCompiledChunkPath(clean) ? null : { file: clean, line: pos.line };
}
