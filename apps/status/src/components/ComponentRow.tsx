import { Badge } from "@hungernet/ui";
import { Check, Minus, X } from "lucide-react";
import type { Component } from "../data";
import { duration, period, uptime, type ComponentView, type State } from "../view";
import { DayStrip } from "./DayStrip";

const BADGES: Record<State, { tone: "success" | "danger" | "neutral"; label: string; Icon: typeof Check }> = {
  up: { tone: "success", label: "Working", Icon: Check },
  down: { tone: "danger", label: "Down", Icon: X },
  unknown: { tone: "neutral", label: "Not checked", Icon: Minus },
};

function Where({ component }: { component: Component }) {
  if (component.kind === "api") return <>{component.description}</>;
  if (component.kind === "minecraft") return <>{component.address}</>;
  return <a href={component.url}>{new URL(component.url).host}</a>;
}

export function ComponentRow({ view, now }: { view: ComponentView; now: number }) {
  const { component, state, outage, players, milliseconds, checks, failures, since, days } = view;
  const { tone, label, Icon } = BADGES[state];
  const share = uptime(checks, failures);
  const summary = share ? `${share} up ${period(since, days[0].day)}` : "Nothing checked yet";

  return (
    <li className="st-component">
      <div className="st-component-head">
        <div>
          <h3>{component.name}</h3>
          <p className="st-where">
            <Where component={component} />
          </p>
        </div>
        <Badge tone={tone}>
          <Icon aria-hidden="true" />
          {label}
        </Badge>
      </div>
      {outage && (
        <p className="st-outage-now">
          {outage.reason}. Down for {duration(now - Date.parse(outage.started_at))}.
        </p>
      )}
      <DayStrip name={component.name} days={days} summary={summary} />
      <p className="st-facts">
        <span>{summary}</span>
        {players && (
          <span>
            {players.online} of {players.max} players online
          </span>
        )}
        {milliseconds !== null && <span>Answered in {milliseconds.toLocaleString()} ms</span>}
      </p>
    </li>
  );
}
