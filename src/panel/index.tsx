import { createRoot } from "react-dom/client";
import { DesignSystem } from "../ds";
import { App } from "./App";
import { ErrorBoundary } from "./ErrorBoundary";
import "./panel.css";

createRoot(document.getElementById("root")!).render(
  <DesignSystem>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </DesignSystem>
);
