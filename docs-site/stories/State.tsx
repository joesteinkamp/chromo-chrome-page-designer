import { useEffect, useRef, type ReactNode } from "react";

/** One labelled state on a specimen page. */
export function State({ name, note, width, panel, wide, children }: { name: string; note?: ReactNode; width?: number; /** Draws the edge of a panel around it */ panel?: boolean; wide?: boolean; children: ReactNode }) {
  return <section className={`fr-state ${panel ? "is-panel" : ""} ${wide ? "fr-wide" : ""}`} style={{ width }}><header><b>{name}</b>{note}</header><div className="fr-box">{children}</div></section>;
}
export const Row = ({ children }: { children: ReactNode }) => <div className="fr-row">{children}</div>;

/** Presses a button inside once, to show what that opens. */
export function Pressed({ name, children }: { name: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    [...box.current!.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === name || b.textContent === name)?.click();
  }, [name]);
  return <div ref={box}>{children}</div>;
}
