import type { Screens, Story } from "../frame";
import { refuse, type Mock } from "../chrome-mock";
import { click, find, get, type } from "../play";
import { comments, connected, SITE, view } from "../fixtures/data";
import type { CommentsView } from "../../src/shared/app";

const story = (v: CommentsView | null, play?: Story["play"], more?: (m: Mock) => void): Story => ({
  mock: (m) => { connected(m); m.app["comments.view"] = v ?? refuse("No site"); more?.(m); },
  render: async () => { const { Comments } = await import("../../src/agent/Comments"); return <Comments url={v ? `${SITE}/` : undefined} canFix onFix={() => {}} />; },
  play: async (m) => { await (v ? get(".ag-stack") : find("the message", () => document.body.innerText.includes("No website"))); await play?.(m); },
});
const openThread = async (n = 0) => { (await get(".ag-comment__head", n)).click(); };
const pointer = { origin: "https://fernhouse.example", repo: "github.com/fernhouse/shop", canvas: "design/home.canvas.json" };

export default {
  comments: {
    list: story(view()),
    thread: story(view(), () => openThread()),
    resolved: story(view(), async () => { (await get("input[type=checkbox]")).click(); await get(".ag-comment", 3); await openThread(2); }),
    moved: story(view(), () => openThread(), (m) => { m.app["comments.reveal"] = { found: false }; }),
    fix: story(view(), async () => { await openThread(1); await click("Fix this"); }),
    empty: story(view({ threads: [] })),
    name: story(view({ me: "" })),
    local: story(view({ canSync: false, threads: comments.slice(0, 1) })),
    unsent: story(view({ unsent: 2, syncError: "Git could not reach the server." })),
    imported: story(view(), async () => { const i = document.querySelector<HTMLInputElement>("input[type=file]")!, d = new DataTransfer(); d.items.add(new File(["{}"], "comments.json")); i.files = d.files; i.dispatchEvent(new Event("change", { bubbles: true })); await get(".ds-notice--success"); }),
    connect: story(view({ site: { ...pointer, confirmed: false }, threads: [] })),
    connected: story(view({ site: { ...pointer, confirmed: true } })),
    "no-canvas": story(view({ threads: [] }), async () => { await click("Connect to this site's canvas"); }),
    failed: story(view(), async () => { await openThread(1); await type("Reply", "I'll add it"); await click("Reply"); await get(".ag-comment .ds-notice--error"); }, (m) => { m.app["comments.add"] = refuse("Your comment was not saved. Try again."); }),
    "no-site": story(null),
  },
} satisfies Screens;
