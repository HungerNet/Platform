import { DiscordIcon, GithubIcon, ModrinthIcon, usePageTitle, YoutubeIcon } from "@hungernet/ui";
import { getDomainConfig } from "@hungernet/api-client";
import { ArrowUpRight, Mail } from "lucide-react";
import type { ReactNode } from "react";
import { SOCIALS } from "../data";

export function Contact() {
  usePageTitle("Contact", "iFamished");
  const domains = getDomainConfig();
  const channels: Array<{ label: string; href: string; description: string; icon: ReactNode }> = [
    { label: "Discord", href: SOCIALS.discord, description: "DM me directly or ping me in shared servers.", icon: <DiscordIcon size={20} /> },
    { label: "Email", href: SOCIALS.email, description: "For longer thoughts, proposals, or anything detailed.", icon: <Mail size={20} /> },
    { label: "GitHub", href: SOCIALS.github, description: "Source code, experiments, and backend tooling.", icon: <GithubIcon size={20} /> },
    { label: "Modrinth", href: SOCIALS.modrinth, description: "Minecraft mods, server tooling, and releases.", icon: <ModrinthIcon size={20} /> },
    { label: "YouTube", href: SOCIALS.youtube, description: "Videos, showcases, and dev content.", icon: <YoutubeIcon size={20} /> },
  ];
  const sites = [
    { label: "hungernet.dev", href: domains.hungernet, description: "The HungerNet project directory and tools." },
    { label: "optifineforfabric.com", href: domains.optifineforfabric, description: "Home of OptiFine for Fabric." },
    { label: "hungersmp.com", href: domains.hungersmp, description: "The Hunger SMP anarchy server." },
    { label: "vigilclient.com", href: domains.vigilclient, description: "Home of Vigil." },
  ];

  return (
    <div className="hn-container if-page">
      <header className="if-page-head">
        <span className="hn-eyebrow">Contact</span>
        <h1>Say hello</h1>
        <p className="hn-lede">Find me across the web, wherever you prefer to reach out.</p>
      </header>
      <ul className="if-contact">
        {channels.map((channel) => (
          <li key={channel.label}>
            <a href={channel.href} rel="me noopener">
              <span className="if-contact-icon" aria-hidden="true">
                {channel.icon}
              </span>
              <span className="if-contact-text">
                <strong>{channel.label}</strong>
                <span>{channel.description}</span>
              </span>
              <ArrowUpRight className="if-contact-arrow" aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
      <section className="hn-band" aria-labelledby="sites-title">
        <div className="hn-band-head">
          <h2 id="sites-title">My sites</h2>
        </div>
        <ul className="if-contact if-contact--sites">
          {sites.map((site) => (
            <li key={site.label}>
              <a href={site.href}>
                <span className="if-contact-text">
                  <strong>{site.label}</strong>
                  <span>{site.description}</span>
                </span>
                <ArrowUpRight className="if-contact-arrow" aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
