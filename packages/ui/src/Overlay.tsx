import { Dialog as RadixDialog, DropdownMenu, Popover as RadixPopover } from "radix-ui";
import { AlertTriangle, X } from "lucide-react";
import { useEffect, useId, useState, type ReactElement, type ReactNode } from "react";
import { Button } from "./Button";
import { cx } from "./cx";
import { Callout } from "./Feedback";
import { Field, Input } from "./Form";

/* ── Dialog ───────────────────────────────────────────────────────────────────────── */

export interface DialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Optional element that opens the dialog. */
  trigger?: ReactElement;
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  tone?: "default" | "danger";
  size?: "sm" | "md" | "lg";
  children?: ReactNode;
  /** Buttons; rendered in the footer bar. */
  footer?: ReactNode;
  /** Prevent closing by Escape / outside click (e.g. while a request runs). */
  dismissible?: boolean;
  /** Render the body inside a <form> that calls this on submit. */
  onSubmit?: () => void;
}

export function Dialog({
  open,
  onOpenChange,
  trigger,
  title,
  description,
  icon,
  tone = "default",
  size = "md",
  children,
  footer,
  dismissible = true,
  onSubmit,
}: DialogProps) {
  const block = (event: Event) => {
    if (!dismissible) event.preventDefault();
  };
  const inner = (
    <>
      <div className="hn-dialog-header">
        {icon && <span className={cx("hn-dialog-icon", tone === "danger" && "hn-dialog-icon--danger")}>{icon}</span>}
        <RadixDialog.Title className="hn-dialog-title">{title}</RadixDialog.Title>
        {description ? (
          <RadixDialog.Description className="hn-dialog-description">{description}</RadixDialog.Description>
        ) : (
          <RadixDialog.Description className="hn-visually-hidden">{title}</RadixDialog.Description>
        )}
      </div>
      {children && <div className="hn-dialog-body">{children}</div>}
      {!children && <div style={{ height: "var(--space-5)" }} />}
      {footer && <div className="hn-dialog-footer">{footer}</div>}
    </>
  );
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <RadixDialog.Trigger asChild>{trigger}</RadixDialog.Trigger>}
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="hn-overlay" />
        <RadixDialog.Content
          className={cx("hn-dialog", size !== "md" && `hn-dialog--${size}`)}
          onEscapeKeyDown={block}
          onPointerDownOutside={block}
          onInteractOutside={block}
        >
          {onSubmit ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                onSubmit();
              }}
              style={{ display: "contents" }}
            >
              {inner}
            </form>
          ) : (
            inner
          )}
          {dismissible && (
            <RadixDialog.Close asChild>
              <button type="button" className="hn-btn hn-btn--ghost hn-btn--icon hn-btn--sm hn-dialog-close" aria-label="Close">
                <X />
              </button>
            </RadixDialog.Close>
          )}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

export const DialogClose = RadixDialog.Close;

/* ── ConfirmDialog ────────────────────────────────────────────────────────────────── */

export interface ConfirmOptions {
  title: ReactNode;
  description?: ReactNode;
  /** Label of the confirming button (default "Confirm"). */
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "default" | "danger";
  /** Require typing this text before the action unlocks (for irreversible actions). */
  confirmText?: string;
  /** Extra content above the type-to-confirm field. */
  details?: ReactNode;
}

export interface ConfirmDialogProps extends ConfirmOptions {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** May be async; the dialog stays open with a spinner until it settles and shows the error if it throws. */
  onConfirm: () => unknown | Promise<unknown>;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  onConfirm,
  title,
  description,
  details,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "default",
  confirmText,
}: ConfirmDialogProps) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputId = useId();

  useEffect(() => {
    if (open) {
      setTyped("");
      setError("");
      setBusy(false);
    }
  }, [open]);

  const locked = Boolean(confirmText) && typed.trim() !== confirmText;

  async function run() {
    if (locked || busy) return;
    setBusy(true);
    setError("");
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !busy && onOpenChange(next)}
      title={title}
      description={description}
      tone={tone}
      size="sm"
      icon={tone === "danger" ? <AlertTriangle /> : undefined}
      dismissible={!busy}
      onSubmit={run}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={busy}>{cancelLabel}</Button>
          </DialogClose>
          <Button type="submit" variant={tone === "danger" ? "danger" : "primary"} disabled={locked} loading={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {details || confirmText || error ? (
        <>
          {details}
          {confirmText && (
            <Field
              label={
                <>
                  Type <strong className="hn-mono">{confirmText}</strong> to confirm
                </>
              }
            >
              <Input
                id={inputId}
                value={typed}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setTyped(event.target.value)}
              />
            </Field>
          )}
          {error && <Callout tone="danger">{error}</Callout>}
        </>
      ) : null}
    </Dialog>
  );
}

/* ── Sheet (mobile navigation) ────────────────────────────────────────────────────── */

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
}

export function Sheet({ open, onOpenChange, title, children }: SheetProps) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="hn-overlay" />
        <RadixDialog.Content className="hn-sheet">
          <div className="hn-cluster" style={{ justifyContent: "space-between" }}>
            <RadixDialog.Title className="hn-eyebrow">{title}</RadixDialog.Title>
            <RadixDialog.Close asChild>
              <button type="button" className="hn-btn hn-btn--ghost hn-btn--icon hn-btn--sm" aria-label="Close menu">
                <X />
              </button>
            </RadixDialog.Close>
          </div>
          <RadixDialog.Description className="hn-visually-hidden">{title}</RadixDialog.Description>
          {children}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

/* ── Menu ─────────────────────────────────────────────────────────────────────────── */

export interface MenuProps {
  trigger: ReactElement;
  children: ReactNode;
  align?: "start" | "center" | "end";
  side?: "top" | "right" | "bottom" | "left";
  minWidth?: number | string;
  modal?: boolean;
}

export function Menu({ trigger, children, align = "end", side = "bottom", minWidth, modal = false }: MenuProps) {
  return (
    <DropdownMenu.Root modal={modal}>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="hn-menu"
          align={align}
          side={side}
          sideOffset={6}
          collisionPadding={8}
          style={{ minWidth: minWidth ?? "12rem" }}
        >
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export interface MenuItemProps {
  children: ReactNode;
  icon?: ReactNode;
  shortcut?: ReactNode;
  onSelect?: () => void;
  /** Render the single child (a link) as the item. */
  asChild?: boolean;
  danger?: boolean;
  disabled?: boolean;
}

export function MenuItem({ children, icon, shortcut, onSelect, asChild, danger, disabled }: MenuItemProps) {
  const className = cx("hn-menu-item", danger && "hn-menu-item--danger");
  if (asChild) {
    return (
      <DropdownMenu.Item asChild className={className} disabled={disabled} onSelect={onSelect}>
        {children}
      </DropdownMenu.Item>
    );
  }
  return (
    <DropdownMenu.Item className={className} disabled={disabled} onSelect={onSelect}>
      {icon}
      <span>{children}</span>
      {shortcut && <span className="hn-menu-item-shortcut">{shortcut}</span>}
    </DropdownMenu.Item>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <DropdownMenu.Label className="hn-menu-label">{children}</DropdownMenu.Label>;
}

export function MenuSeparator() {
  return <DropdownMenu.Separator className="hn-menu-separator" />;
}

export interface MenuRadioProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  options: ReadonlyArray<{ value: T; label: ReactNode; icon?: ReactNode }>;
}

export function MenuRadio<T extends string>({ value, onValueChange, options }: MenuRadioProps<T>) {
  return (
    <DropdownMenu.RadioGroup value={value} onValueChange={(next) => onValueChange(next as T)}>
      {options.map((option) => (
        <DropdownMenu.RadioItem
          key={option.value}
          value={option.value}
          className="hn-menu-item"
          onSelect={(event) => event.preventDefault()}
        >
          {option.icon}
          <span>{option.label}</span>
          <DropdownMenu.ItemIndicator className="hn-menu-item-shortcut">●</DropdownMenu.ItemIndicator>
        </DropdownMenu.RadioItem>
      ))}
    </DropdownMenu.RadioGroup>
  );
}

/** Raw slot for custom content (e.g. an identity header) inside a Menu. */
export const MenuGroup = DropdownMenu.Group;

/* ── Popover ──────────────────────────────────────────────────────────────────────── */

export interface PopoverProps {
  trigger: ReactElement;
  children: ReactNode;
  align?: "start" | "center" | "end";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  "aria-label"?: string;
}

export function Popover({ trigger, children, align = "start", open, onOpenChange, className, ...aria }: PopoverProps) {
  return (
    <RadixPopover.Root open={open} onOpenChange={onOpenChange}>
      <RadixPopover.Trigger asChild>{trigger}</RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content className={cx("hn-popover", className)} align={align} sideOffset={6} collisionPadding={8} {...aria}>
          {children}
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}
