import { Tabs as RadixTabs, ToggleGroup } from "radix-ui";
import { ChevronRight } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { cx } from "./cx";

/* ── Tabs (in-page panels) ────────────────────────────────────────────────────────── */

export interface TabItem<T extends string = string> {
  value: T;
  label: ReactNode;
  count?: number;
  content: ReactNode;
  disabled?: boolean;
}

export interface TabsProps<T extends string = string> {
  items: ReadonlyArray<TabItem<T>>;
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T) => void;
  className?: string;
  /** Has every panel in the page and hides the others, for text that search engines should find. */
  keepMounted?: boolean;
  "aria-label"?: string;
}

export function Tabs<T extends string = string>({
  items,
  value,
  defaultValue,
  onValueChange,
  className,
  keepMounted,
  ...aria
}: TabsProps<T>) {
  return (
    <RadixTabs.Root
      value={value}
      defaultValue={defaultValue ?? items[0]?.value}
      onValueChange={(next) => onValueChange?.(next as T)}
      className={cx("hn-stack", className)}
      style={{ gap: "var(--space-6)" }}
    >
      <RadixTabs.List className="hn-tabs-list" {...aria}>
        {items.map((item) => (
          <RadixTabs.Trigger key={item.value} value={item.value} className="hn-tab" disabled={item.disabled}>
            {item.label}
            {item.count !== undefined && <span className="hn-tab-count">{item.count}</span>}
          </RadixTabs.Trigger>
        ))}
      </RadixTabs.List>
      {items.map((item) => (
        <RadixTabs.Content key={item.value} value={item.value} className="hn-tabs-content" forceMount={keepMounted || undefined}>
          {item.content}
        </RadixTabs.Content>
      ))}
    </RadixTabs.Root>
  );
}

/* ── NavTabs (route-backed tabs) ──────────────────────────────────────────────────── */

export interface NavTabItem {
  to: string;
  label: ReactNode;
  end?: boolean;
  count?: number;
}

export function NavTabs({ items, "aria-label": label }: { items: ReadonlyArray<NavTabItem>; "aria-label"?: string }) {
  return (
    <nav className="hn-tabs-list" aria-label={label}>
      {items.map((item) => (
        <NavLink key={item.to} to={item.to} end={item.end} className="hn-tab">
          {item.label}
          {item.count !== undefined && <span className="hn-tab-count">{item.count}</span>}
        </NavLink>
      ))}
    </nav>
  );
}

/* ── Segmented control ────────────────────────────────────────────────────────────── */

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  /** Accessible name when the label is icon-only. */
  ariaLabel?: string;
}

export interface SegmentedControlProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  options: ReadonlyArray<SegmentedOption<T>>;
  "aria-label": string;
  className?: string;
}

export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  className,
  ...aria
}: SegmentedControlProps<T>) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      onValueChange={(next) => next && onValueChange(next as T)}
      className={cx("hn-segmented", className)}
      {...aria}
    >
      {options.map((option) => (
        <ToggleGroup.Item
          key={option.value}
          value={option.value}
          className="hn-segment"
          aria-label={option.ariaLabel}
        >
          {option.icon}
          {option.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}

/* ── Breadcrumbs ──────────────────────────────────────────────────────────────────── */

export interface Crumb {
  label: ReactNode;
  to?: string;
}

export function Breadcrumbs({ items }: { items: ReadonlyArray<Crumb> }) {
  return (
    <nav aria-label="Breadcrumb" className="hn-breadcrumbs">
      {items.map((item, index) => {
        const last = index === items.length - 1;
        return (
          <Fragment key={index}>
            {index > 0 && <ChevronRight aria-hidden="true" />}
            {last || !item.to ? (
              <span aria-current={last ? "page" : undefined}>{item.label}</span>
            ) : (
              <Link to={item.to}>{item.label}</Link>
            )}
          </Fragment>
        );
      })}
    </nav>
  );
}
