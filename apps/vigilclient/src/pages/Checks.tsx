import { Badge, Callout, PageHeader, usePageTitle } from "@hungernet/ui";
import { Link } from "react-router-dom";
import { CHECKS, type Check } from "../checks";
import { REPO_URL } from "../vigil";
import { PAGES } from "../sitePages";

const GROUPS = [
  {
    id: "every-version",
    title: "In every version",
    text: "In 1.8.9 these alert from the start, except for those marked Beta. In Minecraft 1.21.11 and later all of them are in beta, and Throwpot is in 1.8.9 only.",
    checks: CHECKS.filter((check) => !check.modern),
  },
  {
    id: "newer-versions",
    title: "From Minecraft 1.21.11 on",
    text: "Made for modern combat: maces, crystals, totems, shields and spears. All of them are in beta.",
    checks: CHECKS.filter((check) => check.modern),
  },
];

export function Checks() {
  usePageTitle(PAGES["/checks"].title);
  return (
    <div className="hn-container vg-page">
      <PageHeader
        title="Checks"
        description="What Vigil looks for, and what gives it away. Every check compares what a player did with what vanilla Minecraft allows, and keeps the measured values as evidence."
      />

      <section className="vg-prose-section">
        <h2>How a check decides</h2>
        <p className="hn-muted">
          One observation never makes an alert. Each one adds to Vigil's confidence, less and less the higher it is, and the confidence falls again while a
          player behaves normally. An alert needs enough confidence, several observations and, for some checks, more than one kind of them. Latency, lag,
          knockback, potions, ice and the like are taken into account first, always in the player's favor.
        </p>
        <p className="hn-muted">
          Some things stay unnoticed on purpose, because honest players look the same: a push that is only a little smaller, or a connection that is slow all
          the time. A check for these would accuse the wrong people. An alert is a reason to look closer, not proof.
        </p>
      </section>

      {GROUPS.map((group) => (
        <section key={group.id} className="vg-prose-section" aria-labelledby={group.id}>
          <h2 id={group.id}>{group.title}</h2>
          <p className="hn-muted">{group.text}</p>
          <div className="hn-table-wrap">
            <table className="hn-table">
              <thead>
                <tr>
                  <th>Check</th>
                  <th>What gives it away</th>
                </tr>
              </thead>
              <tbody>
                {group.checks.map((check) => (
                  <Row key={check.name} check={check} />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <Callout title="What Beta means">
        A check in beta collects evidence, but alerts only while <strong>Beta checks</strong> is on, in the side bar of Vigil's menu. It leaves beta once
        recordings of honest play stay clean. You can help with that: Status → Record this session, then Make a copy to send.
      </Callout>
      <p className="hn-muted" style={{ marginTop: "var(--space-6)" }}>
        Which checks fit a server's combat, 1.8's or modern, Vigil finds out itself, or you choose. More detail is in Vigil's{" "}
        <a href={`${REPO_URL}/blob/master/docs/DETECTION_FRAMEWORK.md`}>detection framework</a> and in{" "}
        <a href={`${REPO_URL}/blob/master/docs/TRIED_AGAINST.md`}>what the checks were tried against</a>. See also{" "}
        <Link to="/features">all features</Link>.
      </p>
    </div>
  );
}

function Row({ check }: { check: Check }) {
  return (
    <tr>
      <td className="vg-nowrap">
        {check.name} {check.beta && <Badge>Beta</Badge>}
      </td>
      <td className="hn-muted">{check.what}</td>
    </tr>
  );
}
