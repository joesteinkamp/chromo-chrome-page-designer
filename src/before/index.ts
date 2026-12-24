import { app } from "../shared/app";
import { restoreScroll } from "../shared/frame";

const b = await app("before.frame", {}).catch(() => null);
if (b) {
  const f = document.createElement("iframe");
  // Same-origin so we can set the scroll position. Scripts stay off.
  f.setAttribute("sandbox", "allow-same-origin");
  f.onload = () => {
    f.contentWindow!.scrollTo(b.x, b.y);
    restoreScroll(f.contentDocument!);
    f.style.opacity = "1";
  };
  f.srcdoc = b.html;
  document.body.append(f);
}
export {};
