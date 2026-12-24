/** Projects the user has added, so the extension can offer them. */
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export interface SavedProject { path: string; name: string; missing?: boolean }

const file = (stateDir: string) => path.join(stateDir, "projects.json");
const load = async (stateDir: string): Promise<string[]> => {
  const v = await readFile(file(stateDir), "utf8").then(JSON.parse, () => []);
  return Array.isArray(v) ? v.filter((p) => typeof p === "string" && path.isAbsolute(p)) : [];
};
async function save(stateDir: string, list: string[]) {
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  const tmp = `${file(stateDir)}.${process.pid}`;
  await writeFile(tmp, JSON.stringify(list, null, 2));
  await rename(tmp, file(stateDir));
}
export const isFolder = (p: string) => stat(p).then((s) => s.isDirectory(), () => false);

/** Most recently used first. */
export async function listProjects(stateDir: string): Promise<SavedProject[]> {
  return Promise.all((await load(stateDir)).map(async (p) => ({ path: p, name: path.basename(p), ...((await isFolder(p)) ? {} : { missing: true }) })));
}
export async function rememberProject(stateDir: string, project: string): Promise<void> {
  await save(stateDir, [project, ...(await load(stateDir)).filter((p) => p !== project)].slice(0, 30));
}
/** Only forgets it. The folder is not touched. */
export async function forgetProject(stateDir: string, project: string): Promise<void> {
  await save(stateDir, (await load(stateDir)).filter((p) => p !== project));
}
