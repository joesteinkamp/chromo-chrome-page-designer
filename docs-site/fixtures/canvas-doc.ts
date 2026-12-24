/** One canvas with every kind of object on it. */
import type { CanvasDoc, CanvasNode } from "../../companion/src/canvas-model";

const text = (id: string, t: string, style: CanvasNode["style"] = {}): CanvasNode => ({ id, type: "text", text: t, style });
const row = (id: string, name: string, price: string): CanvasNode => ({ id, type: "frame", name, style: { display: "flex", justifyContent: "space-between", alignItems: "center", background: "transparent" }, children: [text(`${id}-n`, name), text(`${id}-p`, price, { fontWeight: "600" })] });
const leaf = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 280"><rect width="280" height="280" fill="#dcebd9"/><path d="M140 262C60 232 24 172 40 96 52 44 98 18 140 22c42-4 88 22 100 74 16 76-20 136-100 166z" fill="#1f6b45"/></svg>')}`;

export const pagesDoc: CanvasDoc = { version: 1, name: "Home", nodes: [
  { id: "home", type: "page", route: "/", x: 0, y: 0 },
  { id: "care", type: "page", route: "/care", x: 1520, y: 0 },
] };

export const doc: CanvasDoc = { version: 1, name: "Home", nodes: [
  { id: "ideas", type: "section", name: "Shapes and icons", x: 0, y: 700, width: 900, height: 520, children: [
    { id: "rect", type: "rect", name: "Tile", x: 40, y: 60, width: 160, height: 120, style: { background: "#1f6b45", borderRadius: "14px" } },
    { id: "ellipse", type: "ellipse", name: "Dot", x: 240, y: 60, width: 120, height: 120, style: { background: "#e8b64c" } },
    { id: "line", type: "line", name: "Rule", x: 400, y: 120, width: 160, height: 0, style: { stroke: "#12402a", strokeWidth: 3 } },
    { id: "path", type: "path", name: "Stem", x: 600, y: 60, width: 120, height: 120, viewBox: "0 0 120 120", d: "M10 110C10 40 60 10 110 10C110 70 70 110 10 110Z", style: { fill: "#dcebd9", stroke: "#1f6b45", strokeWidth: 3 } },
    { id: "icon", type: "icon", name: "Basket icon", icon: "cart", x: 780, y: 90, width: 48, height: 48, style: { color: "#12402a" } },
    { id: "bite", type: "group", name: "Leaf cut out", x: 40, y: 250, width: 180, height: 180, boolean: "subtract", children: [{ id: "bite-a", type: "ellipse", x: 0, y: 0, width: 180, height: 180, style: { background: "#1f6b45" } }, { id: "bite-b", type: "ellipse", x: 90, y: 60, width: 120, height: 120 }] },
    { id: "masked", type: "group", name: "Round photo", x: 280, y: 250, width: 180, height: 180, mask: true, children: [{ id: "mask-s", type: "ellipse", x: 0, y: 0, width: 180, height: 180 }, { id: "mask-i", type: "image", src: leaf, x: 0, y: 0, width: 180, height: 180 }] },
    { id: "group", type: "group", name: "Price tag", x: 520, y: 280, width: 150, height: 70, children: [{ id: "group-a", type: "rect", x: 0, y: 0, width: 150, height: 70, style: { background: "#ffffff", border: "1px solid #12402a", borderRadius: "8px" } }, { ...text("group-b", "£24", { fontSize: "24px", fontWeight: "700" }), x: 50, y: 18 }] },
    { id: "image", type: "image", name: "Monstera", src: leaf, x: 720, y: 250, width: 140, height: 180, style: { borderRadius: "14px" } },
  ] },
  { id: "basket", type: "frame", name: "Basket", status: "idea", context: "Use the shared Button. Prices come from the cart API.", x: 1000, y: 700, width: 390, height: 520, style: { display: "flex", flexDirection: "column", gap: "16px", padding: "24px", background: "#ffffff" }, children: [
    text("title", "Your basket", { fontSize: "28px", fontWeight: "700", color: "var(--leaf-dark, #12402a)" }), row("item-1", "Snake plant", "£24"), row("item-2", "Pothos", "£12"),
    { id: "pay", type: "frame", name: "Pay button", reusable: true, height: 48, style: { display: "flex", justifyContent: "center", alignItems: "center", background: "var(--leaf, #1f6b45)", borderRadius: "999px" }, children: [text("pay-t", "Pay £36", { color: "#ffffff", fontWeight: "600" })] },
  ] },
  { id: "phone", type: "frame", name: "Phone menu", status: "building", x: 1480, y: 700, width: 390, height: 520, style: { background: "#f7f4ec" }, children: [{ ...text("phone-t", "Plants\nCare\nVisit", { fontSize: "28px", lineHeight: "1.6" }), x: 24, y: 32 }, { id: "copy", type: "instance", name: "Pay button copy", ref: "pay", x: 24, y: 400, width: 342, height: 48, overrides: { "pay-t": { text: "Go to basket" } } }] },
  { id: "visit", type: "frame", name: "Visit us", status: "built", route: "/visit", x: 1960, y: 700, width: 390, height: 520, style: { background: "#dcebd9" }, children: [{ ...text("visit-t", "Open Tuesday to Sunday", { fontSize: "24px" }), x: 24, y: 32 }] },
  { id: "options", type: "variants", name: "Basket options", x: 0, y: 1320, width: 900, height: 420, source: { route: "/" }, children: ["A", "B"].map((l, i): CanvasNode => ({ id: `option-${l}`, type: "frame", name: `Option ${l}`, status: "idea", x: 30 + i * 440, y: 50, width: 400, height: 340, style: { background: i ? "#12402a" : "#ffffff" }, children: [{ ...text(`option-${l}-t`, "Your basket", { fontSize: "28px", color: i ? "#ffffff" : "#12402a" }), x: 24, y: 24 }] })) },
  { id: "note", type: "note", text: "Try one with the total at the top.", x: 1000, y: 1320, width: 240 },
  { id: "locked", type: "rect", name: "Backdrop", locked: true, x: 1300, y: 1320, width: 200, height: 140, style: { background: "#f3e6c8" } },
  { id: "hidden", type: "rect", name: "Old tile", hidden: true, x: 1560, y: 1320, width: 200, height: 140 },
] };
/** The designs with the two pages above them. */
export const fullDoc: CanvasDoc = { ...doc, nodes: [{ id: "home", type: "page", route: "/", x: 0, y: 0, width: 900 }, { id: "care", type: "page", route: "/care", x: 1000, y: 0, width: 900 }, ...doc.nodes] };
