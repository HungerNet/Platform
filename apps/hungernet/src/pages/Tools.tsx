import { Card, PageHeader, usePageTitle } from "@hungernet/ui";
import { ArrowRight, Mail, Network, Server } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

const TOOLS: Array<{ to: string; icon: ReactNode; title: string; description: string }> = [
  {
    to: "/tools/srv-generator",
    icon: <Network />,
    title: "Minecraft SRV record",
    description: "Generate the DNS record that lets players join with a domain and no port.",
  },
  {
    to: "/tools/email",
    icon: <Mail />,
    title: "Send mail as your domain",
    description: "Step-by-step Gmail “Send mail as” setup using Cloudflare Email Routing.",
  },
  {
    to: "/hosting",
    icon: <Server />,
    title: "Server hosting",
    description: "The Minecraft host we use and recommend.",
  },
];

export function Tools() {
  usePageTitle("Tools", "HungerNet");
  return (
    <div className="hn-container hub-page">
      <PageHeader title="Tools" description="Small utilities for running Minecraft servers and domains. Everything runs in your browser." />
      <div className="hn-grid" style={{ ["--grid-min" as string]: "17rem" } as React.CSSProperties}>
        {TOOLS.map((tool) => (
          <Link key={tool.to} to={tool.to} className="hub-tool-card">
            <Card>
              <span className="hub-tool-icon" aria-hidden="true">
                {tool.icon}
              </span>
              <h2>{tool.title}</h2>
              <p className="hn-muted">{tool.description}</p>
              <span className="hub-tool-more">
                Open <ArrowRight size={14} />
              </span>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
