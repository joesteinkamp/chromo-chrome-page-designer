import type { ReactNode } from "react";
import { Theme } from "@astryxdesign/core/theme";
import { SizeProvider } from "@astryxdesign/core/SizeContext";
import { chromoTheme } from "../theme/chromo.js";

/** Wraps every extension page. Follows the system's light or dark setting unless given a mode. */
export function DesignSystem({ children, size = "md", mode = "system" }: { children: ReactNode; mode?: "system" | "light" | "dark"; size?: "sm" | "md" | "lg" }) {
  return <Theme theme={chromoTheme} mode={mode}><SizeProvider value={size}>{children}</SizeProvider></Theme>;
}
