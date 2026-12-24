import type { ReactNode } from "react";
import { Kbd } from "@astryxdesign/core/Kbd";

interface Props {
  /** Astryx key names, such as "mod+z". Give several for a pair such as copy and paste */
  keys?: string | string[];
  /** A mouse action. After `keys`, it is done while holding them */
  gesture?: string;
  children: ReactNode;
}
export function Shortcut({ keys = [], gesture, children }: Props) {
  return (
    <li className="ds-shortcut">
      <span className="ds-shortcut__keys">{[keys].flat().map((k) => <Kbd key={k} keys={k} />)}{gesture && <span className="ds-shortcut__gesture">{gesture}</span>}</span>
      <span>{children}</span>
    </li>
  );
}
export const ShortcutList = ({ children }: { children: ReactNode }) => <ul className="ds-shortcuts">{children}</ul>;
