/** The extension's Before page, with a stored picture to show. */
import { installChrome } from "./chrome-mock";
import { pages } from "./fixtures/data";

const m = installChrome();
m.app["before.frame"] = { html: pages["/"].html.replace("Plants that forgive you", "Houseplants for everyone"), x: 0, y: 0 };
void import("../src/before/index");
