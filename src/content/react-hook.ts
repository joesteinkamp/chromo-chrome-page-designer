/**
 * Runs in the page's own world at document_start, before React. Registered only
 * for sites where the background found no real React DevTools.
 */
import { installReactHook } from "./install-react-hook";

installReactHook();
