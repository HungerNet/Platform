import { useLayoutEffect, useRef } from "react";

/** Add / edit / remove / reorder bullet points. Enter adds a bullet below. */
export function BulletListEditor({
  bullets,
  onChange,
  disabled,
  max = 24,
}: {
  bullets: string[];
  onChange: (bullets: string[]) => void;
  disabled?: boolean;
  max?: number;
}) {
  const inputs = useRef<Array<HTMLInputElement | null>>([]);
  // Focus is applied synchronously after the re-render (before the next keystroke is
  // processed), so typing straight after Enter never lands in the previous bullet.
  const pendingFocus = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (pendingFocus.current === null) return;
    inputs.current[pendingFocus.current]?.focus();
    pendingFocus.current = null;
  });

  const focus = (index: number) => {
    pendingFocus.current = index;
  };
  const set = (index: number, value: string) => onChange(bullets.map((item, i) => (i === index ? value : item)));
  const insert = (index: number) => {
    if (bullets.length >= max) return;
    onChange([...bullets.slice(0, index), "", ...bullets.slice(index)]);
    focus(index);
  };
  const remove = (index: number) => {
    onChange(bullets.filter((_, i) => i !== index));
    focus(Math.max(0, index - 1));
  };
  const move = (index: number, offset: number) => {
    const target = index + offset;
    if (target < 0 || target >= bullets.length) return;
    const next = [...bullets];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
    focus(target);
  };

  return (
    <div className="bullet-editor">
      {bullets.length === 0 && <p className="muted">No bullets yet.</p>}
      <ul>
        {bullets.map((bullet, index) => (
          <li key={index} className="bullet-editor-row">
            <span className="bullet-editor-dot" aria-hidden="true" />
            <input
              ref={(element) => {
                inputs.current[index] = element;
              }}
              value={bullet}
              maxLength={300}
              disabled={disabled}
              aria-label={`Bullet ${index + 1}`}
              placeholder="Describe a feature or highlight"
              onChange={(event) => set(index, event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  insert(index + 1);
                } else if (event.key === "Backspace" && !bullet) {
                  event.preventDefault();
                  remove(index);
                } else if (event.altKey && event.key === "ArrowUp") {
                  event.preventDefault();
                  move(index, -1);
                } else if (event.altKey && event.key === "ArrowDown") {
                  event.preventDefault();
                  move(index, 1);
                }
              }}
            />
            <div className="bullet-editor-actions">
              <button type="button" aria-label={`Move bullet ${index + 1} up`} disabled={disabled || index === 0} onClick={() => move(index, -1)}>
                ↑
              </button>
              <button
                type="button"
                aria-label={`Move bullet ${index + 1} down`}
                disabled={disabled || index === bullets.length - 1}
                onClick={() => move(index, 1)}
              >
                ↓
              </button>
              <button type="button" aria-label={`Remove bullet ${index + 1}`} disabled={disabled} onClick={() => remove(index)}>
                ×
              </button>
            </div>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="glass-btn glass-btn--sm glass-btn--ghost"
        disabled={disabled || bullets.length >= max}
        onClick={() => insert(bullets.length)}
      >
        + Add bullet
      </button>
    </div>
  );
}
