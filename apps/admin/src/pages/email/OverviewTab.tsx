import { Button, Callout, Card, Stat } from "@hungernet/ui";
import { Link } from "react-router-dom";
import { relativeTime, useHasPermission } from "../../lib";
import { EmailChart } from "./EmailChart";
import type { EmailOverview } from "./types";

export function OverviewTab({ overview }: { overview: EmailOverview }) {
  const can = useHasPermission();
  const manages = can("admin.email.manage");
  return (
    <div className="hn-stack" style={{ gap: "var(--space-5)" }}>
      {overview.available ? (
        !overview.worker_running && (
          <Callout tone="warning" title="Nothing is sending the queue">
            Email is set up, but the API's background worker {overview.worker_last_run_at ? `last ran ${relativeTime(overview.worker_last_run_at)}` : "hasn't run yet"}.
            Messages wait in the queue until it does. Check that the API is running with <code>EMAIL_WORKER_ENABLED</code> on.
          </Callout>
        )
      ) : (
        <Callout
          tone="warning"
          title="Email isn't going out"
          action={
            manages && (
              <Button asChild size="sm">
                <Link to={overview.settings.enabled ? "/email/connections" : "/email/settings"}>Fix this</Link>
              </Button>
            )
          }
        >
          {overview.problem} Until then, people can't reset a forgotten password or confirm their address.
        </Callout>
      )}
      {overview.development_drop && (
        <Callout tone="info" title="Development mode">
          Messages are written to files on the server (<code>EMAIL_DEV_DROP_DIR</code>) and not sent to anyone.
        </Callout>
      )}
      <div className="admin-stats" style={{ marginBottom: 0 }}>
        <Card as="div">
          <Stat label="Sent, last 24 hours" value={overview.sent_last_day.toLocaleString()} />
        </Card>
        <Card as="div">
          <Stat label="Failed, last 24 hours" value={overview.failed_last_day.toLocaleString()} />
        </Card>
        <Card as="div">
          <Stat
            label={overview.oldest_queued_at ? `In the queue, oldest from ${relativeTime(overview.oldest_queued_at)}` : "In the queue"}
            value={overview.queued.toLocaleString()}
          />
        </Card>
      </div>
      <Card title="Last 14 days" description="Messages by the day they were created, in UTC.">
        <EmailChart days={overview.days} />
      </Card>
    </div>
  );
}
