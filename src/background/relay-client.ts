/**
 * WebSocket relay client for connecting the extension to an external relay server.
 * Runs in the background service worker.
 * The relay server bridges the extension to MCP clients (AI coding agents).
 */

import type { Change, ElementData } from "../shared/types";
import type { ComponentContext } from "../shared/export";

export interface RelayStateUpdate {
  pageUrl: string;
  pageTitle: string;
  /** Omitted fields are left unchanged on the relay */
  selectedElement?: ElementData | null;
  changes?: Change[];
  componentMap?: Record<string, ComponentContext>;
}

export interface RelayCommand {
  type: "apply_style" | "apply_text" | "get_element_styles";
  [key: string]: any;
}

// --- Internal state ---

let ws: WebSocket | null = null;
let userId: string | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectDelay = 1000;
let pingInterval: ReturnType<typeof setInterval> | null = null;
let connected = false;
let intentionallyStopped = false;
let commandHandler: ((cmd: RelayCommand) => void) | null = null;
let connectionListeners: Array<(connected: boolean) => void> = [];

const MAX_RECONNECT_DELAY = 8000;
/** Under the 30s worker idle limit: WebSocket traffic resets that timer (Chrome 116+). */
const PING_INTERVAL = 20_000;
/** Wakes the worker to reconnect if it was killed anyway. 30s is Chrome's minimum. */
const RECONNECT_ALARM = "pdRelayReconnect";
const ENABLED_KEY = "relayEnabled";
// Production relay — hosted by extension publisher, no user config needed.
// For local development, override via chrome.storage.sync key "relayUrlOverride".
const RELAY_URL = "wss://chromo-relay.designknowledgebase.com";

// --- Public API ---

/** Start the relay connection */
export async function initRelay(): Promise<void> {
  intentionallyStopped = false;
  await chrome.storage.local.set({ [ENABLED_KEY]: true });
  await chrome.alarms.create(RECONNECT_ALARM, { periodInMinutes: 0.5 });
  const id = await getUserId();
  const baseUrl = await getRelayBaseUrl();
  connect(`${baseUrl}/ws?id=${id}`);
}

/** Stop the relay connection */
export async function stopRelay(): Promise<void> {
  intentionallyStopped = true;
  await chrome.storage.local.set({ [ENABLED_KEY]: false });
  await chrome.alarms.clear(RECONNECT_ALARM);
  cleanup();
}

/** Reconnect after a worker restart if sync was on. Safe to call repeatedly. */
export async function resumeRelay(): Promise<void> {
  if (ws && ws.readyState <= WebSocket.OPEN) return;
  const stored = await chrome.storage.local.get(ENABLED_KEY);
  if (stored[ENABLED_KEY]) await initRelay();
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === RECONNECT_ALARM) void resumeRelay();
});
void resumeRelay();

export const isRelayEnabled = async (): Promise<boolean> => (await chrome.storage.local.get(ENABLED_KEY))[ENABLED_KEY] === true;

/** Whether the relay WebSocket is currently connected */
export function isRelayConnected(): boolean {
  return connected;
}

/** Returns the MCP endpoint URL that AI agents should connect to */
export async function getRelayEndpoint(): Promise<string> {
  const id = await getUserId();
  const baseUrl = await getRelayBaseUrl();
  // Convert ws:// to http:// for the MCP endpoint
  const httpBase = baseUrl.replace(/^ws:\/\//, "http://").replace(/^wss:\/\//, "https://");
  return `${httpBase}/mcp/${id}`;
}

/**
 * Get or generate this device's relay ID. It is the relay's only credential,
 * so it is random (128 bits) and stored per device: a synced ID would make two
 * signed-in browsers keep replacing each other's connection.
 */
export async function getUserId(): Promise<string> {
  if (userId) return userId;
  const result = await chrome.storage.local.get("relayDeviceId");
  if (result.relayDeviceId) return (userId = result.relayDeviceId as string);
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const id = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  await chrome.storage.local.set({ relayDeviceId: id });
  return (userId = id);
}

/** Push a state update to the relay server */
export function pushStateUpdate(data: RelayStateUpdate): void {
  if (!connected || !ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify({ type: "state_update", data }));
  } catch {
    // WebSocket may have closed between the check and the send
  }
}

/** Register a handler for commands received from the relay */
export function onRelayCommand(handler: (cmd: RelayCommand) => void): void {
  commandHandler = handler;
}

/** Register a listener for connection status changes */
export function onConnectionChange(listener: (connected: boolean) => void): void {
  connectionListeners.push(listener);
}

// --- Internal ---

async function getRelayBaseUrl(): Promise<string> {
  // Allow dev override, but production users never set this
  const result = await chrome.storage.sync.get("relayUrlOverride");
  return result.relayUrlOverride || RELAY_URL;
}

function connect(url: string): void {
  cleanup();

  try {
    ws = new WebSocket(url);
  } catch (err) {
    console.warn("Page Designer relay: WebSocket creation failed:", err);
    scheduleReconnect(url);
    return;
  }

  ws.onopen = () => {
    connected = true;
    reconnectDelay = 1000; // Reset backoff on success
    notifyConnectionChange(true);

    // Start keepalive ping
    pingInterval = setInterval(() => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: "ping" }));
        } catch {
          // ignore
        }
      }
    }, PING_INTERVAL);
  };

  ws.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      if (data.type === "pong") return; // Ignore pong responses

      if (commandHandler && data.type) {
        commandHandler(data as RelayCommand);
      }
    } catch {
      console.warn("Page Designer relay: Failed to parse message:", event.data);
    }
  };

  ws.onclose = () => {
    const wasConnected = connected;
    connected = false;
    if (wasConnected) {
      notifyConnectionChange(false);
    }
    if (!intentionallyStopped) {
      scheduleReconnect(url);
    }
  };

  ws.onerror = () => {
    // onclose will fire after onerror, so reconnect logic is handled there
  };
}

function cleanup(): void {
  if (pingInterval) {
    clearInterval(pingInterval);
    pingInterval = null;
  }
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (ws) {
    try {
      ws.onclose = null; // Prevent reconnect on intentional close
      ws.onerror = null;
      ws.onmessage = null;
      ws.onopen = null;
      ws.close();
    } catch {
      // ignore
    }
    ws = null;
  }
  if (connected) {
    connected = false;
    notifyConnectionChange(false);
  }
}

function scheduleReconnect(url: string): void {
  if (intentionallyStopped) return;
  if (reconnectTimer) clearTimeout(reconnectTimer);

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect(url);
  }, reconnectDelay);

  // Exponential backoff: 1s, 2s, 4s, 8s max
  reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY);
}

function notifyConnectionChange(isConnected: boolean): void {
  for (const listener of connectionListeners) {
    try {
      listener(isConnected);
    } catch {
      // ignore listener errors
    }
  }
}
