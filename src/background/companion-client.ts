/** Connection to `npx chromo`. Both sides prove they hold the pairing code. */
import { PORTS, type CompanionEvent, type Method, type Methods } from "../../companion/src/protocol";
import type { CompanionStatus, HelperState } from "../shared/app";
import { emit, handle } from "./bus";

const KEY = "companion";
const ALARM = "companion-reconnect";
interface Saved { token?: string; path?: string }

let saved: Saved = {};
const loaded = chrome.storage.local.get(KEY).then((r) => { saved = r[KEY] ?? {}; });
const save = () => chrome.storage.local.set({ [KEY]: saved });

let ws: WebSocket | null = null;
let status: CompanionStatus = { state: "unpaired", projects: [] };
let seq = 0;
const waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
const listeners = new Set<(e: CompanionEvent) => void>();
const openListeners = new Set<() => void>();
let ping: ReturnType<typeof setInterval> | null = null;
let connecting: Promise<void> | null = null;

export const onCompanion = (fn: (e: CompanionEvent) => void) => { listeners.add(fn); };
export const onCompanionOpen = (fn: () => void) => { openListeners.add(fn); };
export const companionStatus = () => status;

function setStatus(s: Partial<CompanionStatus>) {
  status = { ...status, ...s };
  emit({ event: "status", data: status });
}

async function proof(token: string, side: "client" | "server", nonce: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(token), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`${side}:${nonce}`))), (b) => b.toString(16).padStart(2, "0")).join("");
}

type Probe = { ws: WebSocket; name: string; path: string } | "refused" | null;

function probe(port: number, token: string): Promise<Probe> {
  return new Promise((resolve) => {
    const s = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const mine = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
    let done = false;
    const end = (v: Probe) => { if (done) return; done = true; clearTimeout(t); if (!v || v === "refused") s.close(); resolve(v); };
    const t = setTimeout(() => end(null), 3000);
    s.onerror = () => end(null);
    s.onclose = (e) => end(e.code === 4003 ? "refused" : null);
    s.onmessage = async (e) => {
      const m = JSON.parse(e.data);
      if (m.hello) s.send(JSON.stringify({ proof: await proof(token, "client", m.nonce), nonce: mine }));
      // The server must prove itself too, or another program could pose as it.
      else if (m.ready) end(m.proof === (await proof(token, "server", mine)) ? { ws: s, name: m.name, path: m.path } : null);
    };
  });
}

export function connect(): Promise<void> {
  return (connecting ??= doConnect().finally(() => { connecting = null; }));
}

async function doConnect(): Promise<void> {
  await loaded;
  if (ws?.readyState === WebSocket.OPEN) return;
  const token = saved.token;
  if (!token) { setStatus({ state: "unpaired", projects: [], name: undefined, path: undefined }); return; }
  if (status.state !== "connected") setStatus({ state: "searching" });
  const found = await Promise.all(PORTS.map((p) => probe(p, token)));
  const ok = found.filter((f): f is Exclude<Probe, "refused" | null> => !!f && f !== "refused");
  const projects = ok.map(({ name, path }) => ({ name, path }));
  const pick = ok.find((f) => f.path === saved.path) ?? ok[0];
  for (const f of ok) if (f !== pick) f.ws.close();
  if (!pick || saved.token !== token) {
    pick?.ws.close();
    setStatus({ state: found.includes("refused") ? "wrong-code" : "searching", projects, name: undefined, path: undefined });
    chrome.alarms.create(ALARM, { delayInMinutes: 0.5 });
    return;
  }
  ws = pick.ws;
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.pong) return;
    if (m.event) { emit({ event: "companion", data: m }); for (const l of listeners) l(m); return; }
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.error !== undefined) w.reject(new Error(m.error)); else w.resolve(m.result);
  };
  const mine = ws;
  ws.onclose = () => {
    if (ws !== mine) return;
    ws = null;
    if (ping) clearInterval(ping);
    for (const w of waiting.values()) w.reject(new Error("The connection to your project closed."));
    waiting.clear();
    setStatus({ state: saved.token ? "searching" : "unpaired", name: undefined, path: undefined });
    chrome.alarms.create(ALARM, { delayInMinutes: 0.5 });
    setTimeout(() => void connect(), 1500);
  };
  ws.onerror = () => {};
  // Also keeps this worker alive while connected.
  ping = setInterval(() => { if (mine.readyState === WebSocket.OPEN) mine.send('{"ping":1}'); }, 20_000);
  chrome.alarms.clear(ALARM);
  setStatus({ state: "connected", name: pick.name, path: pick.path, projects });
  for (const l of openListeners) l();
}

function drop() { const s = ws; ws = null; if (ping) clearInterval(ping); for (const w of waiting.values()) w.reject(new Error("Disconnected.")); waiting.clear(); s?.close(); }

export async function callCompanion<M extends Method>(method: M, params: Methods[M]["params"]): Promise<Methods[M]["result"]> {
  if (ws?.readyState !== WebSocket.OPEN) await connect();
  const s = ws;
  if (s?.readyState !== WebSocket.OPEN) throw new Error("Open your project in the Agent tab first.");
  return new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    s.send(JSON.stringify({ id, method, params }));
  });
}

// --- Starting projects ourselves, after the one-time setup ---

export const HOST = "com.chromo.companion";
/** The oldest installed copy that understands us. */
const OLDEST = "0.4.0";
interface HostState { version: string; token: string; projects: HelperState["projects"]; picked?: string | null }

/** One request to the installed copy. An open port also keeps this worker alive. */
function host(m: object): Promise<HostState> {
  return new Promise((resolve, reject) => {
    const port = chrome.runtime.connectNative(HOST);
    port.onDisconnect.addListener(() => reject(Object.assign(new Error(chrome.runtime.lastError?.message ?? "Chromo stopped."), { gone: true })));
    port.onMessage.addListener((r: any) => { port.disconnect(); if (r.ok) resolve(r.data); else reject(new Error(r.error)); });
    port.postMessage(m);
  });
}
const older = (a: string, b: string) => { const [x, y] = [a, b].map((v) => v.split(".").map(Number)); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i]; return false; };

let helperReady = () => {};
export const onHelperReady = (fn: () => void) => { helperReady = fn; };

/** The browser vouches for the installed copy, so its pairing code needs no typing. */
async function adopt(h: HostState): Promise<HelperState> {
  await loaded;
  if (saved.token !== h.token) { saved = { ...saved, token: h.token }; await save(); drop(); void connect(); }
  const state = older(h.version, OLDEST) ? "outdated" : "ready";
  if (state === "ready") helperReady();
  return { state, projects: h.projects };
}
handle("helper.status", async (): Promise<HelperState> => {
  try { return await adopt(await host({ cmd: "list" })); }
  catch (e) { if ((e as any).gone) return { state: "missing", projects: [] }; throw e; }
});
handle("helper.add", async () => { const h = await host({ cmd: "add" }); return { ...(await adopt(h)), added: h.picked ?? null }; });
handle("helper.remove", async ({ path }) => adopt(await host({ cmd: "remove", path })));
handle("helper.start", async ({ path }) => {
  await adopt(await host({ cmd: "start", path }));
  if (connecting) await connecting;
  saved.path = path; await save();
  if (status.path !== path) drop();
  await connect();
  if (status.path !== path) throw new Error("Your project started, but Page Designer could not connect to it. Try again.");
  return status;
});

handle("companion.status", async () => { await connect(); return status; });
handle("companion.pair", async ({ code }) => {
  const token = code.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(token)) throw new Error("That does not look like a pairing code. Copy the whole line that npx chromo prints.");
  await loaded;
  drop();
  saved = { ...saved, token };
  await save();
  if (connecting) await connecting;
  await connect();
  return status;
});
handle("companion.forget", async () => { await loaded; saved = {}; await save(); drop(); chrome.alarms.clear(ALARM); setStatus({ state: "unpaired", name: undefined, path: undefined, projects: [] }); return status; });
handle("companion.use", async ({ path }) => { await loaded; saved.path = path; await save(); drop(); await connect(); return status; });

chrome.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) void connect(); });
void loaded.then(() => { if (saved.token) void connect(); });
