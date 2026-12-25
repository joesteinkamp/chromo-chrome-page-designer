/**
 * Optional `chromo.config.json`. Data only: nothing in it is executed to read
 * it, and its commands need the same consent as any other.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

export const CONFIG_FILE = "chromo.config.json";

export interface ProjectConfig { devCommand?: string; setupCommand?: string; routes?: string[] }

const KEYS = new Set(["devCommand", "setupCommand", "routes"]);

/** A config with any mistake is ignored as a whole, and the mistake reported. */
export async function readProjectConfig(projectDir: string): Promise<{ config: ProjectConfig | null; error?: string }> {
  const bad = (why: string) => ({ config: null, error: `${CONFIG_FILE} ${why}` });
  let text: string;
  try { text = await readFile(path.join(projectDir, CONFIG_FILE), "utf8"); }
  catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT" ? { config: null } : bad("could not be read."); }
  let raw: unknown;
  // The parser's own message quotes the file, so it is left out.
  try { raw = JSON.parse(text); } catch { return bad("is not valid JSON."); }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return bad("must contain an object.");
  const unknown = Object.keys(raw).filter((k) => !KEYS.has(k));
  if (unknown.length) return bad(`has settings that are not allowed: ${unknown.map((k) => `"${k.slice(0, 40)}"`).join(", ")}. Only devCommand, setupCommand and routes are.`);

  const config: ProjectConfig = {};
  for (const key of ["devCommand", "setupCommand"] as const) {
    const v = (raw as Record<string, unknown>)[key];
    if (v === undefined) continue;
    if (typeof v !== "string" || !v.trim() || v.length > 500 || v.includes("\0")) return bad(`"${key}" must be a command of up to 500 characters.`);
    config[key] = v.trim();
  }
  const routes = (raw as Record<string, unknown>).routes;
  if (routes !== undefined) {
    // "//host/path" is another site's address, not a page of this one.
    const ok = (r: unknown) => typeof r === "string" && r.startsWith("/") && !r.startsWith("//") && !r.includes("://") && !/[\s\0]/.test(r);
    if (!Array.isArray(routes) || routes.length > 200 || !routes.every(ok)) return bad('"routes" must be up to 200 paths that start with "/".');
    config.routes = routes as string[];
  }
  return { config };
}
