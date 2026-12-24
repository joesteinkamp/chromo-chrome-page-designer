import { createRoot } from "react-dom/client";
import { DesignSystem } from "../ds";
import { Popup } from "./Popup";
import "./popup.css";

createRoot(document.getElementById("root")!).render(<DesignSystem><Popup /></DesignSystem>);
