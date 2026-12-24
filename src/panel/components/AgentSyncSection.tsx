import { useState, useEffect, useCallback } from "react";
import type { Message } from "../../shared/messages";
import { Button, StatusDot, Switch } from "../../ds";
import "./agent-sync.css";

export interface AgentSyncStatus {
  enabled: boolean;
  status: "connected" | "disconnected" | "connecting";
  endpoint: string;
  userId: string;
}

interface AgentSyncSectionProps {
  syncStatus: AgentSyncStatus;
}

export function AgentSyncSection({ syncStatus }: AgentSyncSectionProps) {
  const [copied, setCopied] = useState(false);

  const handleToggle = useCallback(() => {
    const msg: Message = syncStatus.enabled
      ? { type: "AGENT_SYNC_DISABLE" }
      : { type: "AGENT_SYNC_ENABLE" };
    chrome.runtime.sendMessage(msg);
  }, [syncStatus.enabled]);

  const handleCopyConfig = useCallback(async () => {
    const command = `claude mcp add --transport http chromo-designer ${syncStatus.endpoint}`;
    await navigator.clipboard.writeText(command);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [syncStatus.endpoint]);

  const status = {
    connected: { variant: "success", label: "Connected" },
    connecting: { variant: "warning", label: "Connecting…" },
    disconnected: { variant: "neutral", label: "Disconnected" },
  } as const;
  const { variant, label } = status[syncStatus.status];

  return (
    <section className="pd-agent-sync">
      <Switch size="sm" label="Agent Sync" labelPosition="start" labelSpacing="spread" description="Connect to AI coding agents via MCP" value={syncStatus.enabled} onChange={handleToggle} />
      {syncStatus.enabled && (
        <>
          <div className="pd-agent-sync__status">
            <StatusDot variant={variant} label={label} isPulsing={syncStatus.status === "connecting"} />
            <span>{label}</span>
            <code className="pd-agent-sync__endpoint">{syncStatus.endpoint}</code>
          </div>
          <Button size="sm" label={copied ? "Copied!" : "Copy MCP Config"} onClick={handleCopyConfig} />
          <p className="pd-agent-sync__note">Run this command once in your terminal to connect Claude Code.</p>
        </>
      )}
    </section>
  );
}
