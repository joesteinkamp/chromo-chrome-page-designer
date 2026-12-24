/** Canvas tools offered to the agents we launch. */
import { NODE_TYPES, findNode, type CanvasOp } from "./canvas-model.js";
import type { CanvasStore } from "./canvas-store.js";
import type { PageContext } from "./protocol.js";

const file = { type: "string", description: "Canvas file, for example design/home.canvas.json" };
const TOOLS = [
  { name: "canvas_list", description: "List the design canvases in this project.", inputSchema: { type: "object", properties: {} } },
  { name: "canvas_get", description: "Read a canvas, or one node of it. Nodes are ideas and references, not code.", inputSchema: { type: "object", properties: { file, node: { type: "string" } }, required: ["file"] } },
  {
    name: "canvas_apply",
    description: "Edit a canvas by node id. Always use this instead of writing the JSON file, so nobody's edits are lost. Frames lay out children with CSS flexbox in `style`. Use project tokens such as var(--brand).",
    inputSchema: {
      type: "object", required: ["file", "ops"],
      properties: {
        file,
        ops: {
          type: "array", items: {
            type: "object", required: ["op"],
            properties: {
              op: { enum: ["add", "update", "remove", "move"] }, id: { type: "string" }, parent: { type: "string" }, index: { type: "number" },
              node: { type: "object", description: "For add", properties: { id: { type: "string" }, type: { enum: NODE_TYPES }, name: { type: "string" }, x: { type: "number" }, y: { type: "number" }, width: { type: "number" }, height: { type: "number" }, text: { type: "string" }, style: { type: "object" }, children: { type: "array" } }, required: ["id", "type"] },
              set: { type: "object", description: "For update: fields to change. null removes one. style merges." },
            },
          },
        },
      },
    },
  },
  { name: "canvas_mark_built", description: "Call after building a canvas design in code, with the route where it can be seen.", inputSchema: { type: "object", required: ["file", "node", "route"], properties: { file, node: { type: "string" }, route: { type: "string" } } } },
  { name: "page_selection", description: "What the designer currently has selected in the browser.", inputSchema: { type: "object", properties: {} } },
];

export async function handleMcp(msg: any, canvas: CanvasStore, selection: () => PageContext | undefined): Promise<any | null> {
  if (msg?.id === undefined || msg.id === null) return null; // notification
  const reply = (result: unknown) => ({ jsonrpc: "2.0", id: msg.id, result });
  switch (msg.method) {
    case "initialize": return reply({ protocolVersion: msg.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "chromo", version: "0.3.0" } });
    case "ping": return reply({});
    case "tools/list": return reply({ tools: TOOLS });
    case "tools/call": {
      try {
        return reply({ content: [{ type: "text", text: await call(msg.params?.name, msg.params?.arguments ?? {}, canvas, selection) }] });
      } catch (e) {
        return reply({ isError: true, content: [{ type: "text", text: (e as Error).message }] });
      }
    }
    default: return { jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "Unknown method" } };
  }
}

async function call(name: string, a: any, canvas: CanvasStore, selection: () => PageContext | undefined): Promise<string> {
  switch (name) {
    case "canvas_list": return JSON.stringify(await canvas.list());
    case "canvas_get": {
      const s = await canvas.get(String(a.file));
      if (s.error) throw new Error(s.error);
      if (!a.node) return JSON.stringify(s.doc);
      const f = findNode(s.doc, String(a.node));
      if (!f) throw new Error(`There is no node "${a.node}".`);
      return JSON.stringify(f.node);
    }
    case "canvas_apply": {
      const ops = (typeof a.ops === "string" ? JSON.parse(a.ops) : a.ops) as CanvasOp[];
      if (!Array.isArray(ops)) throw new Error("ops must be a list.");
      const { state } = await canvas.apply(String(a.file), ops, "agent");
      return `Applied ${ops.length} edits. The canvas has ${state.doc.nodes.length} top-level nodes.`;
    }
    case "canvas_mark_built": {
      const route = String(a.route);
      if (!route.startsWith("/")) throw new Error("route must start with /.");
      await canvas.apply(String(a.file), [{ op: "update", id: String(a.node), set: { status: "built", route } }], "agent");
      return "Marked as built.";
    }
    case "page_selection": return JSON.stringify(selection() ?? null);
    default: throw new Error(`Unknown tool "${name}".`);
  }
}

