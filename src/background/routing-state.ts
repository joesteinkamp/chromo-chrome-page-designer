/**
 * Tab routing state that survives service-worker termination.
 * MV3 kills the worker after ~30s idle; anything held only in module scope is
 * lost, so edits would route to the wrong tab or frame after a restart.
 */
const KEY = "pdRouting";

interface Persisted {
  activeTabId: number | null;
  activeFrameIds: Array<[number, number]>;
  activatedTabs: number[];
}

export const routing = {
  activeTabId: null as number | null,
  /** Per tab: the frame that currently has the selection (0 = top frame) */
  activeFrameIds: new Map<number, number>(),
  /** Tabs where the content script should be running */
  activatedTabs: new Set<number>(),
};

let touched = false;

/** Resolves once state from a previous worker lifetime has been restored. */
export const routingReady: Promise<void> = (async () => {
  try {
    const stored = (await chrome.storage.session.get(KEY))[KEY] as Persisted | undefined;
    if (!stored) return;
    // Events may have arrived while we were loading — newer values win.
    if (!touched) routing.activeTabId ??= stored.activeTabId;
    for (const [tab, frame] of stored.activeFrameIds) {
      if (!routing.activeFrameIds.has(tab)) routing.activeFrameIds.set(tab, frame);
    }
    for (const tab of stored.activatedTabs) routing.activatedTabs.add(tab);
  } catch {
    /* first run */
  }
})();

let timer: ReturnType<typeof setTimeout> | null = null;

/** Call after mutating `routing`. Coalesces writes within one event burst. */
export function persistRouting(): void {
  touched = true;
  if (timer) return;
  timer = setTimeout(async () => {
    timer = null;
    await routingReady;
    const data: Persisted = {
      activeTabId: routing.activeTabId,
      activeFrameIds: [...routing.activeFrameIds],
      activatedTabs: [...routing.activatedTabs],
    };
    chrome.storage.session.set({ [KEY]: data }).catch(() => {});
  }, 20);
}
