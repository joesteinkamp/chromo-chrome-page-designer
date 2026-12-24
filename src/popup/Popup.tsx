import type { Message } from "../shared/messages";
import { Button, Heading, Text } from "../ds";
import { DiamondFilledIcon } from "../panel/icons";

const FEATURES = [
  "Click elements to select and edit styles",
  "Double-click to edit text inline",
  "Drag handles to resize, drag to reorder",
  "Export changes as JSON for developers",
];

export function Popup() {
  const handleActivate = () => {
    chrome.runtime.sendMessage({
      type: "OPEN_SIDE_PANEL",
    } satisfies Message);
    window.close();
  };

  return (
    <main className="pd-popup">
      <div className="pd-popup__header"><DiamondFilledIcon size={16} /><Heading level={1}>Chromo Design</Heading></div>
      <Text color="secondary">
        Visually edit any webpage with a Figma-like interface. Changes are reversible and can be exported for developer handoff.
      </Text>
      <Button variant="primary" size="lg" label="Open Designer Panel" onClick={handleActivate} />
      <ul>{FEATURES.map((f) => <li key={f}>{f}</li>)}</ul>
    </main>
  );
}
