// A page that never finishes loading is read once, and a local sign-in server on another port is never drawn as the app.
import http from "node:http";
import { browser, canvas, check, deadline, finish, until } from "./util.mjs";
deadline(75_000);
let loads = 0; const page = (f) => new Promise((ok) => { const s = http.createServer(f); s.listen(0, "127.0.0.1", () => ok(s)); });
const idp = await page((q, r) => { r.setHeader("content-type", "text/html"); r.end("<h1>Local sign-in</h1>"); });
const app = await page((q, r) => {
  if (q.url === "/hang.png") return; // never answered
  if (q.url === "/private") { r.writeHead(302, { location: `http://localhost:${idp.address().port}/` }); return r.end(); }
  if (q.url === "/") loads++;
  r.setHeader("content-type", "text/html"); r.end('<h1>Slow but here</h1><img src="/hang.png">');
});
const site = `http://localhost:${app.address().port}`, b = await browser(), { ui } = await canvas(b, `?site=${encodeURIComponent(site)}`), t0 = Date.now();
const [slow, away] = await ui.eval(async (u) => Promise.all(["/", "/private"].map((p) => app("pages.capture", { url: u + p }).then((r) => ({ key: r.key }), (e) => ({ error: e.message })))), site);
const took = Date.now() - t0;
check("a page that never finishes loading is still drawn, after one wait", !!slow.key && took < 60_000 && loads === 1, { slow, took, loads });
check("a local sign-in server is reported, not drawn", /went to localhost:/.test(away.error ?? ""), away);
await b.close(); app.closeAllConnections(); app.close(); idp.close(); finish();
