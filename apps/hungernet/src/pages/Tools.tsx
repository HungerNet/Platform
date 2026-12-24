import { Card, PageHeader, usePageTitle } from "@hungernet/ui";
import { Activity, ArrowRight, FileSliders, Image, Mail, Network, Palette, Server, Shell, Terminal } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import { PAGES } from "../sitePages";

interface Tool {
  to: string;
  icon: ReactNode;
  title: string;
  description: string;
}

const GROUPS: ReadonlyArray<{ title: string; tools: ReadonlyArray<Tool> }> = [
  {
    title: "Set up a server",
    tools: [
      {
        to: "/tools/server-properties",
        icon: <FileSliders />,
        title: "server.properties generator",
        description: "Every setting explained, with a file ready to download.",
      },
      {
        to: "/tools/start-script",
        icon: <Terminal />,
        title: "Start script",
        description: "Memory and Java flags for Linux, macOS and Windows.",
      },
      {
        to: "/tools/srv-generator",
        icon: <Network />,
        title: "Minecraft SRV record",
        description: "The DNS record that lets players join with a domain and no port.",
      },
      {
        to: "/hosting",
        icon: <Server />,
        title: "Server hosting",
        description: "The Minecraft host we use and recommend.",
      },
    ],
  },
  {
    title: "Make it look good",
    tools: [
      {
        to: "/tools/motd",
        icon: <Palette />,
        title: "MOTD editor",
        description: "Colours, gradients and a live preview of the server list.",
      },
      {
        to: "/tools/server-icon",
        icon: <Image />,
        title: "Server icon",
        description: "Turn any picture into the 64×64 icon Minecraft wants.",
      },
    ],
  },
  {
    title: "Run it, play on it",
    tools: [
      {
        to: "/tools/server-status",
        icon: <Activity />,
        title: "Server status checker",
        description: "See whether a server is up, who is on it and where its address leads.",
      },
      {
        to: "/tools/nether-portal",
        icon: <Shell />,
        title: "Nether portal calculator",
        description: "Where to build the portal on the other side so the two link up.",
      },
    ],
  },
  {
    title: "Domains and email",
    tools: [
      {
        to: "/tools/email",
        icon: <Mail />,
        title: "Send mail as your domain",
        description: "Step-by-step Gmail “Send mail as” setup using Cloudflare Email Routing.",
      },
    ],
  },
];

export function Tools() {
  usePageTitle(PAGES["/tools"].title);
  return (
    <div className="hn-container hub-page">
      <PageHeader title="Tools" description="Small utilities for running Minecraft servers and domains. They work in your browser, without an account." />
      {GROUPS.map((group) => (
        <section key={group.title} className="hub-tool-group" aria-labelledby={`tools-${group.title}`}>
          <h2 id={`tools-${group.title}`}>{group.title}</h2>
          <div className="hn-grid" style={{ "--grid-min": "17rem" } as CSSProperties}>
            {group.tools.map((tool) => (
              <Link key={tool.to} to={tool.to} className="hub-tool-card">
                <Card>
                  <span className="hub-tool-icon" aria-hidden="true">
                    {tool.icon}
                  </span>
                  <h3>{tool.title}</h3>
                  <p className="hn-muted">{tool.description}</p>
                  <span className="hub-tool-more">
                    Open <ArrowRight size={14} />
                  </span>
                </Card>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
