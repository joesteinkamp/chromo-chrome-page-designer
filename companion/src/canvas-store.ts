/** Owns the canvas files in design/. Every write is by node, never whole-file. */
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { watch, type FSWatcher } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { applyOps, emptyCanvas, parseCanvas, serializeCanvas, CanvasError, type CanvasDoc, type CanvasOp } from "./canvas-model.js";

export interface CanvasState { file: string; doc: CanvasDoc; error?: string }

export class CanvasStore {
  private good = new Map<string, CanvasDoc>();
  private text = new Map<string, string>();
  private tail: Promise<unknown> = Promise.resolve();
  private watcher: FSWatcher | null = null;

  constructor(private project: string, private onChange: (s: CanvasState, by: string) => void) {}

  private abs(file: string): string {
    if (!/^design\/[\w][\w .-]*\.canvas\.json$/.test(file)) throw new Error("Canvas files live in design/ and end in .canvas.json.");
    return path.join(this.project, file);
  }

  async list(): Promise<string[]> {
    const names = await readdir(path.join(this.project, "design")).catch(() => [] as string[]);
    return names.filter((n) => n.endsWith(".canvas.json")).sort().map((n) => `design/${n}`);
  }

  private lock<T>(fn: () => Promise<T>): Promise<T> {
    const job = this.tail.then(fn);
    this.tail = job.catch(() => {});
    return job;
  }

  /** The file is the source of truth. A broken one keeps the last good copy. */
  private async load(file: string): Promise<CanvasState> {
    const text = await readFile(this.abs(file), "utf8").catch(() => null);
    if (text === null) return { file, doc: emptyCanvas(path.basename(file, ".canvas.json")) };
    try {
      const doc = parseCanvas(text);
      this.good.set(file, doc); this.text.set(file, text);
      return { file, doc };
    } catch (e) {
      if (!(e instanceof CanvasError)) throw e;
      return { file, doc: this.good.get(file) ?? emptyCanvas(), error: e.message };
    }
  }

  get(file: string): Promise<CanvasState> { return this.lock(() => this.load(file)); }

  /** Apply edits to whatever is on disk now, so other people's edits survive. */
  apply(file: string, ops: CanvasOp[], by: string): Promise<{ state: CanvasState; inverse: CanvasOp[] }> {
    return this.lock(async () => {
      const cur = await this.load(file);
      if (cur.error) throw new CanvasError(`Fix ${file} before editing it. ${cur.error}`);
      const { doc, inverse } = applyOps(cur.doc, ops);
      const text = serializeCanvas(doc);
      const target = this.abs(file), tmp = `${target}.${process.pid}.tmp`;
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(tmp, text);
      await rename(tmp, target);
      this.good.set(file, doc); this.text.set(file, text);
      const state = { file, doc };
      this.onChange(state, by);
      return { state, inverse };
    });
  }

  /** Save an image under design/assets and return its path. */
  async asset(dataUrl: string): Promise<string> {
    const m = dataUrl.match(/^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) throw new Error("Only images can be saved to the canvas.");
    const bytes = Buffer.from(m[2], "base64");
    if (bytes.length > 10_000_000) throw new Error("Images must be smaller than 10 MB.");
    const ext = { png: "png", jpeg: "jpg", webp: "webp", gif: "gif", "svg+xml": "svg" }[m[1]];
    const rel = `design/assets/${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}.${ext}`;
    await mkdir(path.join(this.project, "design/assets"), { recursive: true });
    await writeFile(path.join(this.project, rel), bytes);
    return rel;
  }

  async readAsset(rel: string): Promise<string> {
    const m = rel.match(/^design\/assets\/([\w-]+)\.(png|jpg|jpeg|webp|gif|svg)$/);
    if (!m) throw new Error("Not a canvas image.");
    const type = m[2] === "svg" ? "svg+xml" : m[2] === "jpg" ? "jpeg" : m[2];
    return `data:image/${type};base64,${(await readFile(path.join(this.project, rel))).toString("base64")}`;
  }

  /** Pick up edits made directly in the file, by a person or by Git. */
  watch(): void {
    const start = () => {
      try {
        let timer: NodeJS.Timeout | null = null;
        this.watcher = watch(path.join(this.project, "design"), () => {
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => void this.rescan(), 80);
        });
        this.watcher.on("error", () => { this.watcher = null; });
        this.watcher.unref();
      } catch { setTimeout(start, 3000).unref(); }
    };
    start();
  }

  private async rescan() {
    for (const file of await this.list()) {
      await this.lock(async () => {
        const text = await readFile(this.abs(file), "utf8").catch(() => null);
        if (text === null || text === this.text.get(file)) return;
        const state = await this.load(file);
        this.text.set(file, text);
        this.onChange(state, "file");
      }).catch(() => {});
    }
  }
  close() { this.watcher?.close(); }
}
