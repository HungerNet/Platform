import { AlertTriangle, Inbox, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Button } from "./Button";
import { cx } from "./cx";
import { Spinner } from "./Feedback";

export interface StateProps {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  bordered?: boolean;
  /** Fill the page area (for route-level states). */
  page?: boolean;
  className?: string;
}

export function EmptyState({ title, description, icon, actions, bordered, page, className }: StateProps) {
  return (
    <div className={cx("hn-state", bordered && "hn-state--bordered", page && "hn-state--page", className)}>
      <span className="hn-state-icon" aria-hidden="true">
        {icon ?? <Inbox />}
      </span>
      <h2 className="hn-state-title">{title}</h2>
      {description && <p className="hn-state-description">{description}</p>}
      {actions && <div className="hn-state-actions">{actions}</div>}
    </div>
  );
}

export interface ErrorStateProps extends Partial<StateProps> {
  error?: unknown;
  onRetry?: () => void;
}

export function errorMessage(error: unknown, fallback = "Something went wrong. Please try again."): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return fallback;
}

export function ErrorState({ title = "Couldn't load this", description, error, onRetry, actions, ...rest }: ErrorStateProps) {
  return (
    <div className={cx("hn-state hn-state--danger", rest.bordered && "hn-state--bordered", rest.page && "hn-state--page")} role="alert">
      <span className="hn-state-icon" aria-hidden="true">
        {rest.icon ?? <AlertTriangle />}
      </span>
      <h2 className="hn-state-title">{title}</h2>
      <p className="hn-state-description">{description ?? errorMessage(error)}</p>
      {(onRetry || actions) && (
        <div className="hn-state-actions">
          {onRetry && (
            <Button leadingIcon={<RefreshCw />} onClick={onRetry}>
              Try again
            </Button>
          )}
          {actions}
        </div>
      )}
    </div>
  );
}

export function LoadingState({ label = "Loading…", page }: { label?: string; page?: boolean }) {
  return (
    <div className={cx("hn-state", page && "hn-state--page")} role="status" aria-live="polite">
      <Spinner size={20} />
      <p className="hn-state-description">{label}</p>
    </div>
  );
}

export interface NotFoundStateProps {
  title?: ReactNode;
  description?: ReactNode;
  homeLabel?: string;
  homeTo?: string;
}

export function NotFoundState({
  title = "Page not found",
  description = "The page you're looking for doesn't exist or was moved.",
  homeLabel = "Go home",
  homeTo = "/",
}: NotFoundStateProps) {
  return (
    <div className="hn-state hn-state--page">
      <span className="hn-state-code" aria-hidden="true">
        404
      </span>
      <h1 className="hn-state-title" style={{ fontSize: "var(--text-xl)" }}>
        {title}
      </h1>
      <p className="hn-state-description">{description}</p>
      <div className="hn-state-actions">
        <Button asChild variant="primary">
          <Link to={homeTo}>{homeLabel}</Link>
        </Button>
      </div>
    </div>
  );
}
