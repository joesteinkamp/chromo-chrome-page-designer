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
    await within(captureReact(tabId), 2000).catch(() => {});
    await new Promise((r) => setTimeout(r, 100));
    return true;
  } catch (err) {
    console.warn("Chromo Design: Cannot inject into this tab:", err);
    return false;
  }
}

/**
 * Prop previews need React's renderer, which React only hands to a DevTools
 * hook that exists before it loads. Where the user has no React DevTools,
 * register ours for this site so the next load has it. Never alongside theirs:
 * whichever hook is installed first wins.
 */
async function captureReact(tabId: number): Promise<void> {
  const { url } = await chrome.tabs.get(tabId);
  if (!url || !/^https?:/.test(url)) return;
  const { protocol, hostname } = new URL(url);
  const id = `react-hook-${protocol}//${hostname}`;
  const [found] = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN" as any,
    func: () => {
      const hook = (window as any).__REACT_DEVTOOLS_GLOBAL_HOOK__;
      return !hook ? "none" : hook.__chromoHook ? "ours" : "theirs";
    },
  });
  if (found?.result === "theirs") {
    await chrome.scripting.unregisterContentScripts({ ids: [id] }).catch(() => {});
  } else if (found?.result === "none" && !(await chrome.scripting.getRegisteredContentScripts({ ids: [id] })).length) {
    // Match patterns have no port, so this covers every port on the host.
    await chrome.scripting.registerContentScripts([{ id, js: ["content/react-hook.js"], matches: [`${protocol}//${hostname}/*`], runAt: "document_start", world: "MAIN" as any, persistAcrossSessions: false }]);
  }
}
