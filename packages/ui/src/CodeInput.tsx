import { useRef, useState, type InputHTMLAttributes } from "react";
import { cx } from "./cx";

export interface CodeInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "size" | "type" | "maxLength"> {
  value: string;
  onChange: (value: string) => void;
  /** Number of digits (default 6). */
  length?: number;
  /** Submit the surrounding form once every digit is filled in. */
  autoSubmit?: boolean;
}

/**
 * A one-time-code field drawn as separate digit boxes.
 *
 * It is one real `<input>` laid over the boxes, not one input per digit, so paste,
 * `autocomplete="one-time-code"` (SMS and password-manager autofill), backspace, labels and
 * screen readers all behave like a normal text field. `Field` passes `id` and the aria props
 * through to that input.
 */
export function CodeInput({
  value,
  onChange,
  length = 6,
  autoSubmit = false,
  className,
  disabled,
  onFocus,
  onBlur,
  ...props
}: CodeInputProps) {
  const ref = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const digits = value.slice(0, length);
  const active = Math.min(digits.length, length - 1);

  // Keep the caret at the end: the boxes show it there, so editing mid-code would confuse.
  const toEnd = () => {
    const input = ref.current;
    if (input) input.setSelectionRange(input.value.length, input.value.length);
  };

  return (
    <div
      className={cx("hn-code", focused && "hn-code--focused", disabled && "hn-code--disabled", className)}
      style={{ ["--code-length" as string]: length }}
    >
      <input
        ref={ref}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern={`[0-9]{${length}}`}
        maxLength={length}
        spellCheck={false}
        disabled={disabled}
        {...props}
        className="hn-code-input"
        value={digits}
        onChange={(event) => {
          const next = event.target.value.replace(/\D/g, "").slice(0, length);
          onChange(next);
          if (autoSubmit && next.length === length && digits.length < length) {
            const form = event.target.form;
            // After React has applied the new value.
            if (form) requestAnimationFrame(() => form.requestSubmit());
          }
        }}
        onSelect={toEnd}
        onFocus={(event) => {
          setFocused(true);
          toEnd();
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
      />
      {Array.from({ length }, (_, index) => (
        <span
          key={index}
          className="hn-code-box"
          aria-hidden="true"
          data-filled={index < digits.length || undefined}
          data-active={(focused && index === active) || undefined}
        >
          {digits[index] ?? ""}
          {focused && index === active && digits.length < length && <span className="hn-code-caret" />}
        </span>
      ))}
    </div>
  );
}
