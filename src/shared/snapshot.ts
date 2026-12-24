export interface PageSnapshot {
  /** Element ids are only valid while this copy of the page is loaded */
  session: string;
  url: string;
  title: string;
  html: string;
  /** Width the page was laid out at. Never changed by the canvas. */
  width: number;
  viewportHeight: number;
  height: number;
  /** Same-site links, for suggesting pages to add */
  routes: string[];
  deployed: boolean;
  at: number;
}

const DB = "chromo-snapshots";
const WEEK = 7 * 24 * 3600 * 1000;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("pages");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction("pages", mode);
      const r = fn(t.objectStore("pages"));
      t.oncomplete = () => resolve(r.result);
      t.onerror = () => reject(t.error);
    });
  } finally { db.close(); }
}

/** Saved on this computer only, and only for local apps. */
export async function putSnapshot(key: string, s: PageSnapshot): Promise<void> {
  if (s.deployed) throw new Error("Snapshots of deployed apps are never stored.");
  await tx("readwrite", (st) => st.put({ ...s, usedAt: Date.now() }, key));
}
export async function getSnapshot(key: string): Promise<PageSnapshot | null> {
  const s = await tx<any>("readonly", (st) => st.get(key));
  if (!s) return null;
  if (Date.now() - s.usedAt > WEEK) { await deleteSnapshot(key); return null; }
  if (Date.now() - s.usedAt > 3600_000) await tx("readwrite", (st) => st.put({ ...s, usedAt: Date.now() }, key));
  return s;
}
export const deleteSnapshot = (key: string) => tx("readwrite", (st) => st.delete(key));
export const clearSnapshots = () => tx("readwrite", (st) => st.clear());
export async function expireSnapshots(): Promise<void> {
  const [keys, all] = [await tx("readonly", (st) => st.getAllKeys()), await tx<any[]>("readonly", (st) => st.getAll())];
  await Promise.all(keys.map((k, i) => (Date.now() - all[i].usedAt > WEEK ? deleteSnapshot(String(k)) : null)));
}
