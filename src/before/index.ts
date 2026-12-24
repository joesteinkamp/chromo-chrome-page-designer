import { app } from "../shared/app";
import { restoreScroll } from "../shared/frame";

const b = await app("before.frame", {}).catch(() => null);
if (b) {
  const f = document.createElement("iframe");
  // Same-origin so we can set the scroll position. Scripts stay off.
  f.setAttribute("sandbox", "allow-same-origin");
  f.onload = async () => {
    const w = f.contentWindow!, d = f.contentDocument!.documentElement;
    // Right after loading the page may not have its full height yet, and a
    // scroll past the end is cut short. Try again for a few frames.
    for (let i = 0; i < 10; i++) {
      w.scrollTo(b.x, b.y);
      if (Math.abs(w.scrollY - b.y) < 2 && Math.abs(w.scrollX - b.x) < 2) break;
      if (i > 2 && w.scrollY > 0 && w.scrollY >= d.scrollHeight - w.innerHeight - 2) break; // Before is a shorter page
      await new Promise(requestAnimationFrame);
    }
    restoreScroll(f.contentDocument!);
    f.style.opacity = "1";
  };
  f.srcdoc = b.html;
  document.body.append(f);
}
export {};
