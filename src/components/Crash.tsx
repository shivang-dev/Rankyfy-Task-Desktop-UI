import { Component, type ErrorInfo, type ReactNode } from "react";

/** Says what went wrong, instead of an empty window, when the interface fails. */
export class Crash extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("The interface failed", error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 bg-canvas p-6 text-center">
        <h1 className="text-[17px] font-semibold text-ink-900">Rankyfy Task ran into a problem</h1>
        <p className="max-w-md text-[14px] leading-5 text-ink-500">Your messages are safe on the server. Reload to carry on, and send the text below to your Rankyfy administrator if it happens again.</p>
        <pre className="max-h-40 max-w-xl select-text overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-surface px-3 py-2 text-left font-mono text-[12.5px] text-ink-700">{error.message || error.name}</pre>
        <button type="button" onClick={() => window.location.reload()} className="mt-1 h-9 rounded-lg bg-ink-900 px-4 text-[13.5px] font-medium text-surface transition-colors hover:bg-ink-800">
          Reload
        </button>
      </div>
    );
  }
}
