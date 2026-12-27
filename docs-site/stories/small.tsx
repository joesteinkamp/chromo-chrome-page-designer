import type { Screens } from "../frame";
import { click } from "../play";

const Popup = async () => { const { Popup } = await import("../../src/popup/Popup"); await import("../../src/popup/popup.css"); return <Popup />; };
const Options = async () => { const { Options } = await import("../../src/options/Options"); await import("../../src/options/options.css"); return <Options />; };

export default {
  popup: { popup: { render: Popup } },
  options: {
    empty: { render: Options },
    saved: { mock: (m) => { m.storage.defaultUnit = "rem"; }, render: Options, play: async () => { await click("Save"); } },
    relay: { mock: (m) => { m.messages.GET_AGENT_SYNC_STATUS = () => { setTimeout(() => m.tell({ type: "AGENT_SYNC_STATUS", enabled: true, status: "connected", endpoint: "https://relay.example.com/mcp/0f3a", userId: "0f3a" })); }; }, render: Options },
    failed: { render: Options, play: async () => { (chrome.runtime as any).lastError = { message: "Storage is full" }; await click("Save"); } },
  },
} satisfies Screens;
