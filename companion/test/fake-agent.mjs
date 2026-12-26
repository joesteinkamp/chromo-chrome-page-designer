// A scripted ACP agent: "set X to Y in FILE" edits a file through the client.
import { createInterface } from "node:readline";
import { appendFileSync } from "node:fs";
let seq = 100, cwd = "", cancelled = false; const wait = new Map(), said = [];
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
const ask = (method, params) => new Promise((r) => { const id = ++seq; wait.set(id, r); send({ id, method, params }); });
const update = (u) => send({ method: "session/update", params: { sessionId: "s1", update: u } });
createInterface({ input: process.stdin }).on("line", async (l) => {
  const m = JSON.parse(l);
  if (!m.method) { wait.get(m.id)?.(m); return; }
  const ok = (result) => send({ id: m.id, result });
  if (m.method === "initialize") ok({ protocolVersion: 1, agentCapabilities: { loadSession: true, promptCapabilities: { image: true }, mcpCapabilities: { http: true } } });
  else if (m.method === "session/new" || m.method === "session/load") {
    cwd = m.params.cwd;
    if (process.env.FAKE_LOG) appendFileSync(process.env.FAKE_LOG, JSON.stringify({ method: m.method, mcp: m.params.mcpServers, meta: m.params._meta }) + "\n");
    ok({ sessionId: "s1", configOptions: [{ id: "model", category: "model", type: "select", currentValue: "m1", options: [{ value: "m1", name: "Model 1" }] }] });
  } else if (m.method === "session/set_config_option") ok({ configOptions: [] });
  else if (m.method === "session/cancel") cancelled = true;
  else if (m.method === "session/prompt") {
    cancelled = false;
    const text = m.params.prompt[0].text; said.push(text);
    if (process.env.FAKE_LOG) appendFileSync(process.env.FAKE_LOG, JSON.stringify({ prompt: text, images: m.params.prompt.filter((b) => b.type === "image").map(({ mimeType, data }) => ({ mimeType, data })) }) + "\n");
    if (/HANG/.test(text)) { while (!cancelled) await new Promise((r) => setTimeout(r, 20)); return ok({ stopReason: "cancelled" }); }
    const n = Number(text.match(/number (\d)/)?.[1] ?? 0);
    for (const [, a, b, f] of text.matchAll(/set (\S+) to (\S+) in (\S+)/g)) {
      update({ sessionUpdate: "tool_call", toolCallId: f, title: `Edit ${f}`, kind: "edit", status: "in_progress" });
      const cur = await ask("fs/read_text_file", { sessionId: "s1", path: `${cwd}/${f}` });
      const old = cur.result?.content ?? "";
      const val = b.replace("$N", String(n));
      const w = await ask("fs/write_text_file", { sessionId: "s1", path: `${cwd}/${f}`, content: old.includes(a) ? old.replace(a, val) : old + val + "\n" });
      update({ sessionUpdate: "tool_call_update", toolCallId: f, status: w.error ? "failed" : "completed" });
      if (w.error) update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "blocked: " + w.error.message } });
    }
    update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "done" } });
    ok({ stopReason: "end_turn" });
  } else if (m.id !== undefined) send({ id: m.id, error: { code: -32601, message: "no" } });
});
