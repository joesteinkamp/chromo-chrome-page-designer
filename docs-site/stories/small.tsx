import type { Screens } from "../frame";
import { click, type } from "../play";

const Popup = async () => { const { Popup } = await import("../../src/popup/Popup"); await import("../../src/popup/popup.css"); return <Popup />; };
const Options = async () => { const { Options } = await import("../../src/options/Options"); await import("../../src/options/options.css"); return <Options />; };

export default {
  popup: { popup: { render: Popup } },
  options: {
    empty: { render: Options },
    key: { mock: (m) => { m.storage.anthropicApiKey = "sk-ant-not-a-real-key"; m.storage.defaultUnit = "rem"; }, render: Options, play: async () => { await click("Show API key"); } },
    saved: { render: Options, play: async () => { await type("Anthropic API Key", "sk-ant-not-a-real-key"); await click("Save"); } },
    failed: { render: Options, play: async () => { (chrome.runtime as any).lastError = { message: "Storage is full" }; await click("Save"); } },
  },
} satisfies Screens;
