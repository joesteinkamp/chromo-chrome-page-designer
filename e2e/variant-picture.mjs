// Several versions from one design: every agent gets the design's picture.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import path from "node:path";
const log = process.env.FAKE_LOG = path.join(mkdtempSync(path.join(tmpdir(), "chromo-log-")), "log"); writeFileSync(log, "");
const { browser, canvas, check, deadline, finish, project, session, until } = await import("./util.mjs");
deadline(55_000);
const doc = JSON.stringify({ version: 1, name: "Home", nodes: [{ id: "idea", type: "frame", name: "Idea", x: 0, y: 0, width: 120, height: 80, style: { background: "#ff0000" } }] });
const [p, b] = await Promise.all([project({ "design/home.canvas.json": doc }), browser()]);
const c = await canvas(b), { ui } = c; await session(ui, p.code);
await ui.eval(async () => {
  (await wait(async () => document.querySelector(".cv-layers .cv-name"))).click(); await press("Agent");
  await press("Prompt options"); (await wait(async () => [...document.querySelectorAll("[role=radio], [role=tab], button")].find((x) => x.offsetParent && x.textContent.trim() === "2"))).click();
  await fill("Prompt", "set Hello to Take$N in index.html"); (await wait(async () => document.querySelector(".ag-composer button[type=submit]:not(:disabled)"))).click();
});
const sent = await until(async () => { const l = readFileSync(log, "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x)).filter((x) => x.prompt); return l.length === 2 && l; }, 30_000);
const pics = (sent || []).map((x) => x.images);
check("both agents get one picture", pics.length === 2 && pics.every((i) => i.length === 1 && i[0].mimeType === "image/png"), sent || await ui.eval(() => document.body.innerText.slice(0, 600)));
const px = pics[0]?.[0] && await ui.eval(async (data) => { const i = await createImageBitmap(await (await fetch("data:image/png;base64," + data)).blob()); const g = new OffscreenCanvas(i.width, i.height).getContext("2d"); g.drawImage(i, 0, 0); return [...g.getImageData(i.width >> 1, i.height >> 1, 1, 1).data]; }, pics[0][0].data);
check("the picture shows the design", px?.[0] > 240 && px[1] < 20, px);
check("no page errors", !c.errs.length, c.errs);
await b.close(); await p.stop(); finish();
