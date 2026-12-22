import { CodeInput, Field, Input } from "@hungernet/ui";

export interface SecondFactorValue {
  /** What was typed: six digits, or a recovery code. */
  value: string;
  recovery: boolean;
}

export const EMPTY_SECOND_FACTOR: SecondFactorValue = { value: "", recovery: false };

/** The request fields for a second factor. */
export function secondFactorBody({ value, recovery }: SecondFactorValue): { code: string } | { recovery_code: string } {
  return recovery ? { recovery_code: value.trim() } : { code: value };
}

export function secondFactorReady({ value, recovery }: SecondFactorValue): boolean {
  return recovery ? value.trim().length >= 10 : value.length === 6;
}

/** Authenticator code, with a way to use a recovery code when the phone is gone. */
export function SecondFactorField({
  id,
  value,
  onChange,
  autoFocus,
  autoSubmit,
}: {
  id: string;
  value: SecondFactorValue;
  onChange: (next: SecondFactorValue) => void;
  autoFocus?: boolean;
  /** Submit the form once six digits are in. */
  autoSubmit?: boolean;
}) {
  return (
    <div className="hn-stack" style={{ gap: "var(--space-2)" }}>
      {value.recovery ? (
        <Field key="recovery" label="Recovery code" hint="One of the codes you saved when you turned on two-factor. Each works once.">
          <Input
            id={`${id}-recovery`}
            mono
            required
            autoFocus
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={24}
            value={value.value}
            onChange={(event) => onChange({ value: event.target.value, recovery: true })}
          />
        </Field>
      ) : (
        <Field key="code" label="Authenticator code">
          <CodeInput
            id={id}
            required
            autoFocus={autoFocus}
            autoSubmit={autoSubmit}
            value={value.value}
            onChange={(code) => onChange({ value: code, recovery: false })}
          />
        </Field>
      )}
      <button
        type="button"
        className="hn-btn hn-btn--link hn-auth-switch"
        onClick={() => onChange({ value: "", recovery: !value.recovery })}
      >
        {value.recovery ? "Use your authenticator app instead" : "Lost your authenticator? Use a recovery code"}
      </button>
    </div>
  );
}
