import { Component, type ReactNode } from "react";
import { Banner } from "../ds";

/** Shown in place of the panel when it crashes. */
export function CrashScreen({ error }: { error: Error }) {
  return (
    <div className="pd-panel__crash">
      <Banner status="error" title="Chromo Design Error" description={error.message} />
      <pre>{error.stack}</pre>
    </div>
  );
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    return this.state.error ? <CrashScreen error={this.state.error} /> : this.props.children;
  }
}
