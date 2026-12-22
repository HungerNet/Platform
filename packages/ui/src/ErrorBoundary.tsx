import { RefreshCw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "./Button";
import { ErrorState } from "./States";

export interface ErrorBoundaryProps {
  children: ReactNode;
  /** Called once per caught error (e.g. to report it). */
  onError?: (error: Error, componentStack: string | null) => void;
  /** When this changes, the children are tried again (e.g. the current path). */
  resetKey?: unknown;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/** The file of a page that a newer deploy has replaced; only a reload gets the new one. */
const STALE_CHUNK = /dynamically imported module|Importing a module script failed|error loading dynamically/i;

/**
 * Shows a message in place of a part of the page that crashed, instead of a blank screen.
 * Apps have one around everything (see `startApp` in @hungernet/auth) and `PageBoundary`
 * around their routes, so navigation still works when one page breaks.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(cause: unknown): ErrorBoundaryState {
    return { error: cause instanceof Error ? cause : new Error(String(cause)) };
  }

  componentDidCatch(cause: unknown, info: ErrorInfo) {
    const error = cause instanceof Error ? cause : new Error(String(cause));
    this.props.onError?.(error, info.componentStack ?? null);
  }

  componentDidUpdate(previous: ErrorBoundaryProps) {
    if (this.state.error && previous.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const stale = STALE_CHUNK.test(error.message);
    return (
      <ErrorState
        page
        title={stale ? "This page has been updated" : "Something broke on this page"}
        description={
          stale
            ? "Reload to get the new version."
            : `It's a problem on our side${this.props.onError ? " and has been reported" : ""}. Try again, or reload the page.`
        }
        onRetry={stale ? undefined : () => this.setState({ error: null })}
        actions={
          <Button leadingIcon={stale ? <RefreshCw /> : undefined} onClick={() => window.location.reload()}>
            Reload the page
          </Button>
        }
      />
    );
  }
}
