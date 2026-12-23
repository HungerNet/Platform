import { Checkbox as RadixCheckbox, RadioGroup, Select as RadixSelect, Switch as RadixSwitch } from "radix-ui";
import { Check, ChevronDown, Minus, Search } from "lucide-react";
import {
  cloneElement,
  forwardRef,
  isValidElement,
  useEffect,
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type TextareaHTMLAttributes,
} from "react";
import { cx } from "./cx";

/* ── Field ────────────────────────────────────────────────────────────────────────── */

export interface FieldProps {
  label: ReactNode;
  /** Help text under the control. */
  hint?: ReactNode;
  /** Error message; marks the control invalid. */
  error?: ReactNode;
  optional?: boolean;
  /** Visually hide the label (it stays available to assistive tech). */
  hideLabel?: boolean;
  className?: string;
  /** A single control; it receives `id`, `aria-describedby` and `aria-invalid`. */
  children: ReactElement<Record<string, unknown>>;
}

export function Field({ label, hint, error, optional, hideLabel, className, children }: FieldProps) {
  const generated = useId();
  const childId = isValidElement(children) ? (children.props.id as string | undefined) : undefined;
  const id = childId ?? generated;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cx("hn-field", className)}>
      <label htmlFor={id} className={cx("hn-label", hideLabel && "hn-visually-hidden")}>
        {label}
        {optional && <span className="hn-label-optional"> (optional)</span>}
      </label>
      {cloneElement(children, {
        id,
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : undefined,
      })}
      {hint && (
        <p id={hintId} className="hn-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="hn-field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/* ── Input / Textarea ─────────────────────────────────────────────────────────────── */

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  size?: "md" | "lg";
  mono?: boolean;
  /** Icon shown inside the left edge. */
  icon?: ReactNode;
  /** Element pinned inside the right edge (e.g. a clear or reveal button). */
  suffix?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { size = "md", mono, icon, suffix, className, ...props },
  ref,
) {
  const input = (
    <input
      ref={ref}
      className={cx("hn-input", size === "lg" && "hn-input--lg", mono && "hn-input--mono", className)}
      {...props}
    />
  );
  if (!icon && !suffix) return input;
  return (
    <div className="hn-input-wrap">
      {icon && (
        <span className="hn-input-icon" aria-hidden="true">
          {icon}
        </span>
      )}
      {input}
      {suffix && <span className="hn-input-suffix">{suffix}</span>}
    </div>
  );
});

export const SearchInput = forwardRef<HTMLInputElement, Omit<InputProps, "icon" | "type">>(
  function SearchInput(props, ref) {
    return <Input ref={ref} type="search" icon={<Search size={16} />} autoComplete="off" {...props} />;
  },
);

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, ...props }, ref) {
    return <textarea ref={ref} className={cx("hn-textarea", className)} {...props} />;
  },
);

/* ── Colour ───────────────────────────────────────────────────────────────────────── */

export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const SWATCHES = [
  "#f97316",
  "#ef4444",
  "#ec4899",
  "#a855f7",
  "#6366f1",
  "#3b82f6",
  "#06b6d4",
  "#10b981",
  "#84cc16",
  "#eab308",
  "#71717a",
  "#18181b",
];

export interface ColorFieldProps {
  label: string;
  /** `#rrggbb`. */
  value: string;
  onChange: (value: string) => void;
  /** Also offer the browser's own colour picker. */
  picker?: boolean;
}

/** A colour: typed as hex, or picked from the presets. */
export function ColorField({ label, value, onChange, picker }: ColorFieldProps) {
  const [text, setText] = useState(value.toUpperCase());
  useEffect(() => setText(value.toUpperCase()), [value]);
  return (
    <div className="hn-stack" style={{ gap: "var(--space-2)" }}>
      <Field label={label} error={HEX_COLOR.test(text) ? undefined : "Use a six-digit hex colour, e.g. #3B82F6."}>
        <Input
          mono
          value={text}
          // Keeps a form from being sent with the last finished colour instead of the typed one.
          pattern={HEX_COLOR.source}
          autoComplete="off"
          spellCheck={false}
          icon={<span className="hn-swatch hn-swatch--inline" style={{ background: value }} />}
          onChange={(event) => {
            const next = `#${event.target.value.replace(/[#\s]/g, "").slice(0, 6)}`;
            setText(next.toUpperCase());
            if (HEX_COLOR.test(next)) onChange(next.toLowerCase());
          }}
        />
      </Field>
      <div className="hn-swatches" role="group" aria-label={`${label} presets`}>
        {SWATCHES.map((swatch) => (
          <button
            key={swatch}
            type="button"
            className="hn-swatch"
            style={{ background: swatch }}
            aria-label={swatch}
            aria-pressed={swatch === value.toLowerCase()}
            onClick={() => onChange(swatch)}
          />
        ))}
        {picker && (
          <input
            type="color"
            className="hn-swatch hn-swatch--picker"
            aria-label="Pick another colour"
            title="Pick another colour"
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </div>
    </div>
  );
}

/* ── Select ───────────────────────────────────────────────────────────────────────── */

export interface SelectOption<T extends string = string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
}

export interface SelectProps<T extends string = string> {
  value: T | undefined;
  onValueChange: (value: T) => void;
  options: ReadonlyArray<SelectOption<T>>;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  name?: string;
  className?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}

/**
 * Single-choice dropdown. Radix forbids empty-string item values, so use a sentinel such as
 * "all" for "no filter" options.
 */
export function Select<T extends string = string>({
  value,
  onValueChange,
  options,
  placeholder = "Select…",
  disabled,
  id,
  name,
  className,
  ...aria
}: SelectProps<T>) {
  return (
    <RadixSelect.Root
      value={value}
      onValueChange={(next) => onValueChange(next as T)}
      disabled={disabled}
      name={name}
    >
      <RadixSelect.Trigger id={id} className={cx("hn-select-trigger", className)} {...aria}>
        <RadixSelect.Value placeholder={placeholder} />
        <RadixSelect.Icon>
          <ChevronDown />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content className="hn-select-content" position="popper" sideOffset={4}>
          <RadixSelect.Viewport>
            {options.map((option) => (
              <RadixSelect.Item
                key={option.value}
                value={option.value}
                disabled={option.disabled}
                className="hn-select-item"
              >
                <RadixSelect.ItemIndicator className="hn-select-indicator">
                  <Check size={14} />
                </RadixSelect.ItemIndicator>
                <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
              </RadixSelect.Item>
            ))}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  );
}

/* ── Checkbox / Switch ────────────────────────────────────────────────────────────── */

export interface CheckboxProps {
  checked: boolean | "indeterminate";
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
}

export function Checkbox({ checked, onCheckedChange, ...props }: CheckboxProps) {
  return (
    <RadixCheckbox.Root
      className="hn-checkbox"
      checked={checked}
      onCheckedChange={(next) => onCheckedChange(next === true)}
      {...props}
    >
      <RadixCheckbox.Indicator>{checked === "indeterminate" ? <Minus /> : <Check />}</RadixCheckbox.Indicator>
    </RadixCheckbox.Root>
  );
}

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
}

export function Switch({ checked, onCheckedChange, ...props }: SwitchProps) {
  return (
    <RadixSwitch.Root className="hn-switch" checked={checked} onCheckedChange={onCheckedChange} {...props}>
      <RadixSwitch.Thumb className="hn-switch-thumb" />
    </RadixSwitch.Root>
  );
}

export interface ToggleRowProps {
  label: ReactNode;
  description?: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  /** "switch" for settings that apply immediately, "checkbox" for selections in a form. */
  control?: "switch" | "checkbox";
}

/** A labelled checkbox or switch with an optional description line. */
export function ToggleRow({ label, description, control = "checkbox", ...props }: ToggleRowProps) {
  const id = useId();
  const Control = control === "switch" ? Switch : Checkbox;
  return (
    <div className="hn-check-row" style={control === "switch" ? { justifyContent: "space-between" } : undefined}>
      {control === "checkbox" && <Control id={id} {...props} />}
      <label htmlFor={id} className="hn-check-row-text" style={{ cursor: "pointer", flex: 1 }}>
        <span>{label}</span>
        {description && <span>{description}</span>}
      </label>
      {control === "switch" && <Control id={id} {...props} />}
    </div>
  );
}

/* ── Radio cards ──────────────────────────────────────────────────────────────────── */

export interface RadioCardOption<T extends string> {
  value: T;
  label: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
}

export interface RadioCardsProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  options: ReadonlyArray<RadioCardOption<T>>;
  columns?: number;
  "aria-label"?: string;
}

export function RadioCards<T extends string>({
  value,
  onValueChange,
  options,
  columns = 1,
  ...aria
}: RadioCardsProps<T>) {
  return (
    <RadioGroup.Root
      className="hn-radio-group"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      value={value}
      onValueChange={(next) => onValueChange(next as T)}
      {...aria}
    >
      {options.map((option) => (
        <RadioGroup.Item key={option.value} value={option.value} className="hn-radio-card">
          {option.icon}
          <span className="hn-check-row-text">
            <span>{option.label}</span>
            {option.description && <span>{option.description}</span>}
          </span>
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}
