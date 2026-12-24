import { cx } from "@hungernet/ui";
import {
  BadgeCheck,
  Ban,
  Bot,
  CalendarClock,
  CheckCircle2,
  CircleDashed,
  CircleQuestionMark,
  Hammer,
  History,
  Minus,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { UNAVAILABLE, type Status } from "./model";

type Tone = "best" | "good" | "plain" | "faint" | "warning" | "danger";

const LOOKS: Record<string, [LucideIcon, Tone]> = {
  verified: [BadgeCheck, "best"],
  checked: [CheckCircle2, "good"],
  automated: [Bot, "plain"],
  untested: [CircleDashed, "faint"],
  broken: [TriangleAlert, "danger"],
  supported: [CheckCircle2, "plain"],
  "in-progress": [Hammer, "warning"],
  planned: [CalendarClock, "warning"],
  considering: [CircleQuestionMark, "faint"],
  "not-planned": [Ban, "faint"],
  nonexistent: [Minus, "faint"],
  [UNAVAILABLE]: [History, "faint"],
};

/** A status as icon and name; the icon alone never carries the meaning. */
export function StatusTag({ status, compact, className }: { status: Pick<Status, "id" | "name">; compact?: boolean; className?: string }) {
  const [Icon, tone] = LOOKS[status.id] ?? [CircleDashed, "plain"];
  return (
    <span className={cx("vg-status", compact && "vg-status--compact", className)} data-tone={tone}>
      <Icon aria-hidden="true" />
      <span className="vg-status-name">{status.name}</span>
    </span>
  );
}
