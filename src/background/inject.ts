/** Loads our content scripts into a tab. */
const injecting = new Map<number, Promise<boolean>>();

const within = <T>(p: Promise<T>, ms: number): Promise<T> =>
  Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error("The page did not respond.")), ms))]);

/**
 * Returns false when the page cannot be reached (chrome:// pages, no
 * permission). Concurrent callers share one injection.
 */
export function ensureContentScript(tabId: number): Promise<boolean> {
  let p = injecting.get(tabId);
  if (!p) {
    p = inject(tabId).finally(() => injecting.delete(tabId));
    injecting.set(tabId, p);
  }
  return p;
}

async function inject(tabId: number): Promise<boolean> {
  const there = await within(chrome.tabs.sendMessage(tabId, { type: "GET_STATE" }, { frameId: 0 }), 1500).then(() => true, () => false);
  if (there) return true;
  try {
    const target = { tabId, allFrames: true };
    // The page-world bridge goes first; framework detection needs it.
    await within(chrome.scripting.executeScript({ target, files: ["content/main-world-bridge.js"], world: "MAIN" as any }), 5000);
    await within(chrome.scripting.executeScript({ target, files: ["content/main.js"] }), 5000);
    await within(chrome.scripting.insertCSS({ target, files: ["content/content.css"] }), 5000);
    await new Promise((r) => setTimeout(r, 100));
    return true;
  } catch (err) {
    console.warn("Chromo Design: Cannot inject into this tab:", err);
    return false;
  }
}
