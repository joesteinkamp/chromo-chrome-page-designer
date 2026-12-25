import { useEffect, useState } from "react";
import type { Message } from "../shared/messages";
import { Button, Heading, StatusDot, Switch, Text } from "../ds";

const LOOK = {
  connected: { variant: "success", label: "Connected" },
  connecting: { variant: "warning", label: "Connecting…" },
  disconnected: { variant: "neutral", label: "Off" },
} as const;

/** MCP over the internet, for agents that do not run on this computer. */
export function OnlineRelay() {
  const [s, setS] = useState<Extract<Message, { type: "AGENT_SYNC_STATUS" }> | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const l = (m: Message) => { if (m.type === "AGENT_SYNC_STATUS") setS(m); };
    chrome.runtime.onMessage.addListener(l);
    chrome.runtime.sendMessage({ type: "GET_AGENT_SYNC_STATUS" } satisfies Message);
    return () => chrome.runtime.onMessage.removeListener(l);
  }, []);
  const on = s?.enabled ?? false;
  return (
    <section className="pd-options__section">
      <Heading level={2}>Agents on another computer</Heading>
      <Text color="secondary">Agents on this computer do not need this. Connect them from the Agent tab in the side panel.</Text>
      <Switch label="Online relay" labelPosition="start" labelSpacing="spread" isDisabled={!s} value={on}
        description="Sends the page address, the selected element and your edits through a server on the internet. Anyone who has your relay address can read them."
        onChange={() => void chrome.runtime.sendMessage({ type: on ? "AGENT_SYNC_DISABLE" : "AGENT_SYNC_ENABLE" } satisfies Message)} />
      {s && on && <>
        <div className="pd-options__relay"><StatusDot {...LOOK[s.status]} /><span>{LOOK[s.status].label}</span><code>{s.endpoint}</code></div>
        <Button label={copied ? "Copied" : "Copy MCP address"} onClick={() => void navigator.clipboard.writeText(s.endpoint).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); })} />
      </>}
    </section>
  );
}
