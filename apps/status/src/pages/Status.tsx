import { Button, Callout, ErrorState, relativeTime, Skeleton, usePageTitle } from "@hungernet/ui";
import { AlertTriangle, CircleCheck, CircleHelp, RefreshCw } from "lucide-react";
import { ComponentRow } from "../components/ComponentRow";
import { DayTable } from "../components/DayTable";
import { Outages } from "../components/Outages";
import type { ComponentGroup, StatusData } from "../data";
import { useStatus } from "../useStatus";
import { componentViews, overview, period, type State } from "../view";

const GROUPS: readonly ComponentGroup[] = ["HungerNet", "Hunger SMP", "Projects"];
const ICONS: Record<State, typeof CircleCheck> = { up: CircleCheck, down: AlertTriangle, unknown: CircleHelp };

export function Status() {
  const { data, failed, now, reload } = useStatus();

  if (!data) {
    return (
      <div className="hn-container hn-container--narrow st-page">
        {failed ? (
          <ErrorState
            page
            title="This page can't get the status right now"
            description="That's a problem with this page, or with your connection. It doesn't mean anything else is down."
            onRetry={reload}
          />
        ) : (
          <div className="hn-stack" role="status" aria-label="Loading the status">
            <Skeleton height={112} />
            <Skeleton height={320} />
            <Skeleton height={220} />
          </div>
        )}
      </div>
    );
  }
  return <Loaded data={data} failed={failed} now={now} reload={reload} />;
}

function Loaded({ data, failed, now, reload }: { data: StatusData; failed: boolean; now: number; reload: () => void }) {
  const views = componentViews(data, now);
  const { state, title, detail } = overview(data, views, now);
  const Icon = ICONS[state];
  const began = views.reduce<number | null>((first, { since }) => (since !== null && (first === null || since < first) ? since : first), null);
  usePageTitle(title, "HungerNet status");

  return (
    <div className="hn-container hn-container--narrow st-page">
      <header className="st-overview" data-state={state}>
        <Icon aria-hidden="true" />
        <div>
          <div role="status">
            <h1>{title}</h1>
            {detail && <p>{detail}</p>}
          </div>
          {data.checked_at && (
            <p className="st-checked">
              Last checked <time dateTime={data.checked_at}>{relativeTime(data.checked_at)}</time>
              {state !== "unknown" && ". Everything is checked once a minute."}
            </p>
          )}
        </div>
      </header>

      {failed && (
        <Callout tone="warning" title="This page couldn't update">
          <p>What you see is from {relativeTime(data.checked_at)}. It tries again every minute.</p>
          <Button size="sm" leadingIcon={<RefreshCw />} onClick={reload}>
            Try now
          </Button>
        </Callout>
      )}

      {GROUPS.map((group) => (
        <section key={group} className="st-group" aria-labelledby={`group-${group}`}>
          <h2 id={`group-${group}`}>{group}</h2>
          <ul className="st-components" role="list">
            {views
              .filter(({ component }) => component.group === group)
              .map((view) => (
                <ComponentRow key={view.component.id} view={view} now={now} />
              ))}
          </ul>
        </section>
      ))}
      <Legend />
      {began !== null && <Outages outages={data.outages} now={now} span={period(began, views[0].days[0].day)} />}
      <DayTable views={views} />
    </div>
  );
}

function Legend() {
  return (
    <ul className="st-legend" role="list" aria-label="What the bars mean">
      <li>
        <span className="st-day" data-kind="good" aria-hidden="true" /> No downtime
      </li>
      <li>
        <span className="st-day" data-kind="bad" style={{ "--down": "45%" }} aria-hidden="true" /> Down for part of the day
      </li>
      <li>
        <span className="st-day" data-kind="none" aria-hidden="true" /> Not checked
      </li>
      <li>Days start at midnight UTC.</li>
      <li className="st-legend-half">On a small screen, the bars show the last 45 days.</li>
    </ul>
  );
}
