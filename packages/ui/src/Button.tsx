import { Slot } from "radix-ui";
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cx } from "./cx";
import { Spinner } from "./Feedback";
import { Tooltip } from "./Tooltip";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "accent"
  | "ghost"
  | "danger"
  | "danger-soft"
  | "link";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner, keeps the width, and disables the button. */
  loading?: boolean;
  block?: boolean;
  /** Render the single child (e.g. a router `<Link>` or `<a>`) with button styling. */
  asChild?: boolean;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "secondary",
    size = "md",
    loading = false,
    block = false,
    asChild = false,
    leadingIcon,
    trailingIcon,
    className,
    disabled,
    type,
    children,
    ...props
  },
  ref,
) {
  const classes = cx(
    "hn-btn",
    `hn-btn--${variant}`,
    size !== "md" && `hn-btn--${size}`,
    block && "hn-btn--block",
    className,
  );
  if (asChild) {
    return (
      <Slot.Root ref={ref} className={classes} {...props}>
        {leadingIcon}
        <Slot.Slottable>{children}</Slot.Slottable>
        {trailingIcon}
      </Slot.Root>
    );
  }
  return (
    <button
      ref={ref}
      type={type ?? "button"}
      className={classes}
      disabled={disabled || loading}
      data-loading={loading || undefined}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <Spinner />}
      {leadingIcon}
      {children !== undefined && children !== null && <span>{children}</span>}
      {trailingIcon}
    </button>
  );
});

export interface IconButtonProps extends Omit<ButtonProps, "children" | "leadingIcon" | "trailingIcon"> {
  /** Accessible name; also shown as a tooltip. */
  label: string;
  icon: ReactNode;
  /** Set false to skip the tooltip (e.g. when the trigger already opens a menu with a title). */
  tooltip?: boolean;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, tooltip = true, variant = "ghost", className, ...props },
  ref,
) {
  const button = (
    <Button
      ref={ref}
      variant={variant}
      aria-label={label}
      className={cx("hn-btn--icon", className)}
      {...props}
      leadingIcon={icon}
    />
  );
  return tooltip ? <Tooltip content={label}>{button}</Tooltip> : button;
});
