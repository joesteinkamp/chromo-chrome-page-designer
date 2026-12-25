/** Edits agents make on the page. Drafts, exactly like the user's own. */
import type { Message } from "../shared/messages";
import { routing } from "./routing-state";

export type Draft = { type: "apply_style"; selector: string; property: string; value: string } | { type: "apply_text"; selector: string; text: string } | { type: "get_element_styles"; selector: string };

export const tell = (tabId: number, message: Message, frameId: number): Promise<any> => chrome.tabs.sendMessage(tabId, message, { frameId }).catch(() => undefined);
export async function framesOf(tabId: number): Promise<number[]> {
  const all = (await chrome.webNavigation.getAllFrames({ tabId }).catch(() => null)) ?? [];
  return [0, ...all.map((f) => f.frameId).filter((id) => id !== 0)];
}

/** False when no frame has that element. */
export async function applyDraft(tabId: number, d: Draft): Promise<boolean> {
  let frame: number | null = d.selector ? null : routing.activeFrameIds.get(tabId) ?? 0;
  if (d.selector) for (const id of await framesOf(tabId)) if ((await tell(tabId, { type: "SELECT_ELEMENT", selector: d.selector }, id))?.found) { frame = id; break; }
  if (frame === null) return false;
  // The page does not answer these two. It handles messages in order, so the answer to the next one means they are done.
  if (d.type === "apply_style") void tell(tabId, { type: "APPLY_STYLE", property: d.property, value: d.value } as Message, frame);
  if (d.type === "apply_text") void tell(tabId, { type: "APPLY_TEXT", selector: d.selector, text: d.text } as Message, frame);
  await tell(tabId, { type: "GET_STATE" }, frame);
  return true;
}
