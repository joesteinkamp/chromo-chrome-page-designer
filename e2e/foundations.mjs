// Source detection in React 19 and Svelte 5, relay commands, and storage keys.
import { browser, check, deadline, finish, vite, until } from "./util.mjs";
deadline();
const apps = process.env.CHROMO_APPS;
const [react, svelte, b] = await Promise.all([vite(`${apps}/react`, 5311), vite(`${apps}/svelte`, 5312), browser()]);
try {
  const pick = (url, selector) => b.sw.eval(async (url, selector) => {
    const id = await open_(url);
    await chrome.scripting.executeScript({ target: { tabId: id }, files: ["content/main-world-bridge.js"], world: "MAIN" });
    await chrome.scripting.executeScript({ target: { tabId: id }, files: ["content/main.js"] });
    log.length = 0;
    const ack = await chrome.tabs.sendMessage(id, { type: "ACTIVATE" }).then(() => chrome.tabs.sendMessage(id, { type: "SELECT_ELEMENT", selector }));
    await sleep(900);
    const sel = log.filter((m) => m.type === "ELEMENT_SELECTED");
    return { ack, info: sel.at(-1)?.data.componentInfo, n: sel.length };
  }, url, selector);
  const r = await pick(react.url, ".card h2");
  check("React 19 component name", r.info?.componentName === "Card", r);
  check("React 19 exact source line", /src\/App\.jsx$/.test(r.info?.sourceFile) && r.info?.sourceLine === 6, r);
  const s = await pick(svelte.url, ".card h2");
  check("Svelte 5 source", /Card\.svelte$/.test(s.info?.sourceFile) && s.info?.sourceLine === 6, s);
  check("Svelte 5 hierarchy", s.info?.componentHierarchy?.includes("App"), s);
  const missing = await pick(react.url, ".nope");
  check("selection reports a miss", missing.ack?.found === false, missing);
  const persisted = await b.sw.eval(async () => (await chrome.storage.session.get("pdRouting")).pdRouting);
  check("routing persisted", typeof persisted?.activeTabId === "number", persisted);
} finally { react.stop(); svelte.stop(); await b.close(); }
finish();
