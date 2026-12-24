import { Button, Callout, Card, PageHeader, usePageTitle } from "@hungernet/ui";
import { ArrowUpRight, Mail, Network } from "lucide-react";
import { Link } from "react-router-dom";
import { PAGES } from "../sitePages";

const AFFILIATE_URL = "https://billing.sparkedhost.com/aff.php?aff=3222";

const POINTS = [
  { title: "Runs any server type", description: "Vanilla, Paper, Fabric, Forge and modpacks." },
  { title: "Web control panel", description: "Console, files, backups and schedules from the browser." },
  { title: "Fits small SMPs and larger communities", description: "Pick a plan by memory and upgrade as you grow." },
];

export function Hosting() {
  usePageTitle(PAGES["/hosting"].title);
  return (
    <div className="hn-container hub-page">
      <PageHeader
        title="Minecraft server hosting"
        description="We host our own servers with SparkedHost and recommend them for SMPs and modded servers."
        actions={
          <Button asChild variant="primary" trailingIcon={<ArrowUpRight />}>
            <a href={AFFILIATE_URL} rel="sponsored noopener">
              View SparkedHost plans
            </a>
          </Button>
        }
      />
      <div className="hn-grid" style={{ ["--grid-min" as string]: "15rem" } as React.CSSProperties}>
        {POINTS.map((point) => (
          <Card key={point.title} title={point.title}>
            <p className="hn-muted">{point.description}</p>
          </Card>
        ))}
      </div>
      <div style={{ height: "var(--space-6)" }} />
      <Callout title="Affiliate link">
        Links on this page are affiliate links: HungerNet may earn a commission if you buy a plan, at no extra cost to you. Plans,
        prices and features are set by SparkedHost; check their site for current details.
      </Callout>
      <section className="hub-section" aria-labelledby="hosting-tools">
        <div className="hub-section-head">
          <h2 id="hosting-tools">After you set up a server</h2>
        </div>
        <div className="hn-cluster">
          <Button asChild leadingIcon={<Network />}>
            <Link to="/tools/srv-generator">Point a domain at it</Link>
          </Button>
          <Button asChild leadingIcon={<Mail />}>
            <Link to="/tools/email">Set up domain email</Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
