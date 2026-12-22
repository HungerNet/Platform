import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { dayName, dayText, uptime, type DayView } from "../view";

/** Even a minute of downtime has to be visible. */
const LEAST = 25;

const kindOf = ({ checks, failures }: DayView) => (checks === 0 ? "none" : failures > 0 ? "bad" : "good");

/**
 * A bar per day. The shape says it as well as the color: a whole bar was a good day, a split
 * one had downtime (more from the top down when there was more), a stub wasn't checked.
 */
export function DayStrip({ name, days, summary }: { name: string; days: readonly DayView[]; summary: string }) {
  const strip = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<{ index: number; x: number } | null>(null);

  const cells = () => [...(strip.current?.querySelectorAll<HTMLElement>("[data-index]") ?? [])];
  const show = (index: number) => {
    const cell = cells()[index];
    if (cell) setActive({ index, x: cell.offsetLeft + cell.offsetWidth / 2 });
  };
  const onPointer = (event: PointerEvent) => {
    const cell = (event.target as Element).closest<HTMLElement>("[data-index]");
    if (cell) show(Number(cell.dataset.index));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const last = days.length - 1;
    // Small screens hide the older half.
    const first = Math.max(0, cells().findIndex((cell) => cell.offsetWidth > 0));
    const at = active?.index ?? last;
    const next = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: first, End: last }[event.key];
    if (event.key === "Escape") setActive(null);
    if (next === undefined) return;
    event.preventDefault();
    show(Math.min(Math.max(next, first), last));
  };

  const day = active && days[active.index];
  return (
    <div className="st-strip">
      <div
        ref={strip}
        className="st-days"
        role="img"
        aria-label={`${name}, day by day: ${summary}. Use the arrow keys to read single days.`}
        tabIndex={0}
        onPointerOver={onPointer}
        onPointerDown={onPointer}
        // A finger "leaves" as soon as it lifts; what it tapped stays until something else is tapped.
        onPointerLeave={(event) => event.pointerType !== "touch" && setActive(null)}
        onKeyDown={onKeyDown}
        onFocus={(event) => !active && event.currentTarget.matches(":focus-visible") && show(days.length - 1)}
        onBlur={() => setActive(null)}
      >
        {days.map((item, index) => (
          <span key={item.day} data-index={index} data-active={active?.index === index || undefined}>
            <span
              className="st-day"
              data-kind={kindOf(item)}
              style={item.failures > 0 ? { "--down": `${Math.max(LEAST, Math.round((item.failures / item.checks) * 100))}%` } : undefined}
            />
          </span>
        ))}
      </div>
      {day && (
        <div className="st-tip" style={{ "--x": `${active.x}px` }} aria-live="polite">
          <span>{dayName(day.day)}</span>
          <strong>{dayText(day)}</strong>
          {day.failures > 0 && <span>{uptime(day.checks, day.failures)} up</span>}
          {day.average !== null && <span>Average answer: {day.average.toLocaleString()} ms</span>}
        </div>
      )}
    </div>
  );
}
