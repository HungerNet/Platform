import { Badge, Button } from "@hungernet/ui";
import { useState } from "react";
import { COMPONENTS, type Outage } from "../data";
import { duration } from "../view";

const FIRST = 10;
const moment = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** `span` says what the list covers, e.g. "in the last 90 days". */
export function Outages({ outages, now, span }: { outages: readonly Outage[]; now: number; span: string }) {
  const [all, setAll] = useState(false);
  const names = new Map(COMPONENTS.map(({ id, name }) => [id, name]));
  const known = outages.filter(({ component }) => names.has(component));

  return (
    <section className="st-group" aria-labelledby="outages">
      <h2 id="outages">Outages</h2>
      {known.length === 0 ? (
        <p className="st-none">None {span}.</p>
      ) : (
        <ol className="st-outages" role="list">
          {(all ? known : known.slice(0, FIRST)).map((outage) => {
            const started = Date.parse(outage.started_at);
            return (
              <li key={`${outage.component} ${outage.started_at}`}>
                <div>
                  <h3>{names.get(outage.component)}</h3>
                  <p>{outage.reason}</p>
                </div>
                <div className="st-outage-when">
                  <time dateTime={outage.started_at}>{moment.format(started)}</time>
                  {outage.ended_at ? (
                    <span>Lasted {duration(Date.parse(outage.ended_at) - started)}</span>
                  ) : (
                    <Badge tone="danger">Still down, {duration(now - started)} so far</Badge>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {known.length > FIRST && !all && (
        <Button size="sm" onClick={() => setAll(true)}>
          Show all {known.length}
        </Button>
      )}
    </section>
  );
}
