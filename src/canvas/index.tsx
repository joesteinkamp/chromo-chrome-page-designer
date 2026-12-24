import { createRoot } from "react-dom/client";
import { DesignSystem } from "../ds";
import { Canvas } from "./Canvas";

createRoot(document.getElementById("root")!).render(<DesignSystem><Canvas /></DesignSystem>);
