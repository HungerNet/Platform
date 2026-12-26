import type { LeaderboardPeriod, LeaderboardSpan } from "@hungernet/types";
import { IconButton, SegmentedControl } from "@hungernet/ui";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { spanName, startsOver } from "../periods";

const PERIODS: Array<{ value: LeaderboardPeriod; label: string }> = [
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "all", label: "All time" },
];

/** The period and date an address asks for. */
export function askedPeriod(params: URLSearchParams): { period: LeaderboardPeriod; date: string | null } {
  const asked = params.get("period");
  return { period: PERIODS.find((item) => item.value === asked)?.value ?? "all", date: params.get("date") };
}

interface PeriodBarProps {
  period: LeaderboardPeriod;
  /** The week or month shown, once it's known. */
  span: LeaderboardSpan | null | undefined;
  onChange: (change: { period?: LeaderboardPeriod; date: string | null }) => void;
}

/** Week, month or all time, and the way to earlier ones. */
export function PeriodBar({ period, span, onChange }: PeriodBarProps) {
  return (
    <div className="smp-board-period">
      <SegmentedControl<LeaderboardPeriod> aria-label="Period" value={period} onValueChange={(next) => onChange({ period: next, date: null })} options={PERIODS} />
      {period !== "all" && span && (
        <div className="smp-period-nav">
          <IconButton size="sm" label={`Previous ${span.kind}`} icon={<ChevronLeft />} disabled={!span.previous} onClick={() => onChange({ date: span.previous })} />
          <span aria-live="polite">
            <strong>{spanName(span)}</strong>
            {!span.next && <span> · starts over {startsOver(span)}</span>}
          </span>
          <IconButton size="sm" label={`Next ${span.kind}`} icon={<ChevronRight />} disabled={!span.next} onClick={() => onChange({ date: span.next })} />
        </div>
      )}
    </div>
  );
}
