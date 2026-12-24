import { createRoot } from "react-dom/client";
import { DesignSystem } from "../ds";
import { Options } from "./Options";
import "./options.css";

createRoot(document.getElementById("root")!).render(<DesignSystem><Options /></DesignSystem>);
