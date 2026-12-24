/**
 * Storage helpers — save and load edits using chrome.storage.local.
 * Keys preserve path case (/Docs and /docs are different routes) and can be
 * scoped to a workspace so Before, After and each variant keep separate edits
 * even when they share a URL.
 */

import type { Change } from "../shared/types";

const STORAGE_PREFIX = "pd_edits_";

export function editsKey(url: string, scope = ""): string {
  return STORAGE_PREFIX + (scope ? `${scope}|` : "") + normalizeUrl(url);
}

export async function saveEdits(url: string, changes: Change[], scope = ""): Promise<void> {
  await chrome.storage.local.set({
    [editsKey(url, scope)]: { url, scope, changes, savedAt: Date.now() },
  });
}

export async function loadEdits(url: string, scope = ""): Promise<Change[] | null> {
  const key = editsKey(url, scope);
  // Edits saved before v0.3 used a fully lowercased key.
  const legacy = STORAGE_PREFIX + normalizeUrl(url).toLowerCase();
  const result = await chrome.storage.local.get(scope ? [key] : [key, legacy]);
  let data = result[key];
  // Only adopt a legacy entry saved from this exact route, not a case variant.
  if (!data && !scope && result[legacy] && normalizeUrl(result[legacy].url) === normalizeUrl(url)) {
    data = result[legacy];
  }
  return data && Array.isArray(data.changes) ? data.changes : null;
}

export async function deleteEdits(url: string, scope = ""): Promise<void> {
  await chrome.storage.local.remove(editsKey(url, scope));
}

export async function hasSavedEdits(url: string, scope = ""): Promise<boolean> {
  const changes = await loadEdits(url, scope);
  return changes !== null && changes.length > 0;
}

export async function listSavedUrls(): Promise<string[]> {
  const all = await chrome.storage.local.get(null);
  return Object.entries(all)
    .filter(([key, value]) => key.startsWith(STORAGE_PREFIX) && value?.url)
    .map(([, value]) => value.url);
}

/** Strip hash and trailing slash. Origins are case-insensitive; paths are not. */
export function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    return u.origin + u.pathname.replace(/\/$/, "") + u.search;
  } catch {
    return url;
  }
}
