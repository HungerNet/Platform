import { ChevronLeft, ChevronRight } from "lucide-react";
import type { HTMLAttributes, KeyboardEvent, ReactNode } from "react";
import { Button } from "./Button";
import { cx } from "./cx";
import { Skeleton } from "./Feedback";
import { EmptyState } from "./States";

/* ── Card ─────────────────────────────────────────────────────────────────────────── */

export interface CardProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  title?: ReactNode;
  description?: ReactNode;
  /** Element at the right of the header (e.g. a button or badge). */
  action?: ReactNode;
  footer?: ReactNode;
  footerAlign?: "end" | "between";
  flush?: boolean;
  as?: "section" | "div" | "article";
}

export function Card({
  title,
  description,
  action,
  footer,
  footerAlign = "end",
  flush,
  as: Tag = "section",
  className,
  children,
  ...props
}: CardProps) {
  return (
    <Tag className={cx("hn-card", flush && "hn-card--flush", className)} {...props}>
      {(title || action) && (
        <div className="hn-card-header" style={flush ? { padding: "var(--space-5) var(--space-5) 0" } : undefined}>
          <div className="hn-stack" style={{ gap: 4, minWidth: 0 }}>
            {title && <h2 className="hn-card-title">{title}</h2>}
            {description && <p className="hn-card-description">{description}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
      {footer && (
        <div className={cx("hn-card-footer", footerAlign === "between" && "hn-card-footer--between")}>{footer}</div>
      )}
    </Tag>
  );
}

/* ── Description list / Stat ──────────────────────────────────────────────────────── */

export function DescriptionList({ items }: { items: ReadonlyArray<{ term: ReactNode; detail: ReactNode }> }) {
  return (
    <dl className="hn-dl">
      {items.map((item, index) => (
        <div key={index} style={{ display: "contents" }}>
          <dt>{item.term}</dt>
          <dd>{item.detail}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Stat({ label, value, loading }: { label: ReactNode; value: ReactNode; loading?: boolean }) {
  return (
    <div className="hn-stat">
      <span className="hn-stat-value">{loading ? <Skeleton width={56} height={28} /> : value}</span>
      <span className="hn-stat-label">{label}</span>
    </div>
  );
}

/* ── DataTable ────────────────────────────────────────────────────────────────────── */

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  align?: "start" | "end";
  /** Narrow, right-aligned action column. */
  actions?: boolean;
  width?: string;
  /** Hide below this viewport width (px). */
  hideBelow?: number;
}

export interface DataTableProps<T> {
  columns: ReadonlyArray<Column<T>>;
  rows: ReadonlyArray<T> | undefined;
  rowKey: (row: T) => string;
  loading?: boolean;
  /** Makes rows activatable (click / Enter). */
  onRowClick?: (row: T) => void;
  empty?: ReactNode;
  caption?: string;
  skeletonRows?: number;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  onRowClick,
  empty,
  caption,
  skeletonRows = 6,
}: DataTableProps<T>) {
  const showSkeleton = loading && !rows?.length;
  if (!showSkeleton && rows && rows.length === 0) {
    return <>{empty ?? <EmptyState bordered title="Nothing here yet" />}</>;
  }
  const handleKey = (event: KeyboardEvent<HTMLTableRowElement>, row: T) => {
    if (onRowClick && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      onRowClick(row);
    }
  };
  const hidden = columns
    .filter((c) => c.hideBelow)
    .map((c) => `@media (max-width:${c.hideBelow}px){[data-col="${c.key}"]{display:none}}`)
    .join("");
  return (
    <div className="hn-table-wrap" aria-busy={loading || undefined}>
      {hidden && <style>{hidden}</style>}
      <table className="hn-table">
        {caption && <caption className="hn-visually-hidden">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                data-col={column.key}
                scope="col"
                style={{ width: column.width, textAlign: column.align === "end" || column.actions ? "right" : undefined }}
              >
                {column.actions ? <span className="hn-visually-hidden">{column.header}</span> : column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody style={loading && !showSkeleton ? { opacity: 0.6 } : undefined}>
          {showSkeleton
            ? Array.from({ length: skeletonRows }, (_, index) => (
                <tr key={index}>
                  {columns.map((column) => (
                    <td key={column.key} data-col={column.key}>
                      <Skeleton width={column.actions ? 24 : `${50 + ((index * 17 + column.key.length * 7) % 40)}%`} />
                    </td>
                  ))}
                </tr>
              ))
            : rows?.map((row) => (
                <tr
                  key={rowKey(row)}
                  data-interactive={onRowClick ? "true" : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  onClick={
                    onRowClick
                      ? (event) => {
                          if ((event.target as HTMLElement).closest("button, a, input, [role=menuitem]")) return;
                          onRowClick(row);
                        }
                      : undefined
                  }
                  onKeyDown={onRowClick ? (event) => handleKey(event, row) : undefined}
                >
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      data-col={column.key}
                      className={cx(
                        column.align === "end" && "hn-cell-numeric",
                        column.actions && "hn-cell-actions",
                      )}
                    >
                      {column.cell(row)}
                    </td>
                  ))}
                </tr>
              ))}
        </tbody>
      </table>
    </div>
  );
}

export interface PaginationProps {
  offset: number;
  limit: number;
  total: number;
  onChange: (offset: number) => void;
  noun?: string;
}

/** Plural nouns passed to Pagination are regular ("users", "events"); drop the s for one. */
function singular(noun: string) {
  return noun.endsWith("s") ? noun.slice(0, -1) : noun;
}

export function Pagination({ offset, limit, total, onChange, noun = "results" }: PaginationProps) {
  if (total === 0) return null;
  const start = offset + 1;
  const end = Math.min(offset + limit, total);
  return (
    <div className="hn-pagination">
      <span className="hn-tabular">
        {start.toLocaleString()}–{end.toLocaleString()} of {total.toLocaleString()} {total === 1 ? singular(noun) : noun}
      </span>
      <div className="hn-cluster" style={{ gap: "var(--space-2)" }}>
        <Button
          size="sm"
          leadingIcon={<ChevronLeft />}
          disabled={offset === 0}
          onClick={() => onChange(Math.max(0, offset - limit))}
        >
          Previous
        </Button>
        <Button
          size="sm"
          trailingIcon={<ChevronRight />}
          disabled={end >= total}
          onClick={() => onChange(offset + limit)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
