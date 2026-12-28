import { Button, DiscordIcon, FaqAccordion, usePageTitle } from "@hungernet/ui";
import { PageHero } from "../components/PageHero";
import { CircleCheck, CircleHelp, CircleX } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { DISCORD_URL } from "../server";
import { PAGES } from "../sitePages";

function Columns({ yesTitle = "Allowed", noTitle = "Not allowed", yes, no }: { yesTitle?: string; noTitle?: string; yes: ReactNode[]; no: ReactNode }) {
  return (
    <div className="smp-rule-columns">
      <div>
        <h3 className="smp-rule-title smp-rule-title--yes">
          <CircleCheck aria-hidden="true" /> {yesTitle}
        </h3>
        <ul>
          {yes.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="smp-rule-title smp-rule-title--no">
          <CircleX aria-hidden="true" /> {noTitle}
        </h3>
        {no}
      </div>
    </div>
  );
}

const list = (items: ReactNode[]) => (
  <ul>
    {items.map((item, index) => (
      <li key={index}>{item}</li>
    ))}
  </ul>
);

const SECTIONS = [
  {
    question: "Cheating",
    answer: (
      <Columns
        yes={[
          "Minecraft clients such as Lunar Client that do not give unfair advantages",
          "Performance mods (Sodium, Lithium, Starlight, etc.)",
          "Cosmetic mods (emotes, capes, UI tweaks)",
          "PC optimization tools (MSI Afterburner, Swills, etc.)",
          "Resource packs such as low fire and other visual enhancements",
        ]}
        no={list([
          "Hacked clients that offer modules designed to provide unfair advantages",
          "Assistive mods (full list at /disallowed-mods)",
          "Any mod designed to duplicate items",
        ])}
      />
    ),
  },
  {
    question: "Exploits & glitches",
    answer: (
      <Columns
        yes={["Attribute swapping", "TNT dupers", "Tripwire duping", "String duping", "Sand and gravel duping"]}
        no={list([
          "Lag machines",
          "Chunk loading for the purpose of increasing server load",
          "Anything that intentionally crashes the server",
          "Duping any items not in the allowed list",
          "Combat logging (leaving the server to escape a fight)",
        ])}
      />
    ),
  },
  {
    question: "Chat & behavior",
    answer: (
      <Columns
        yes={["Spamming", "Trolling", "Cursing"]}
        noTitle="Moderation"
        no={
          <>
            <p>
              Chat behavior is <strong>not moderated.</strong>{" "}
              <a href="https://modrinth.com/mod/no-chat-reports" rel="noopener noreferrer">
                No Chat Reports
              </a>{" "}
              is installed, but Mojang may still ban players for any reason, including chat messages.
            </p>
            <p>The Hunger SMP does not endorse or take responsibility for player chat messages.</p>
          </>
        }
      />
    ),
  },
  {
    question: "Enforcement & bans",
    answer: (
      <Columns
        yesTitle="What staff will do"
        noTitle="What staff will not do"
        yes={[
          "Issue warnings for minor issues",
          "Apply temporary bans for repeated offenses",
          "Ban hackers, exploiters, and rule-breakers",
          "Review appeals through Discord or email",
          "Reimburse players for items lost due to staff error",
        ]}
        no={list([
          "Interfere with gameplay or PvP",
          "Ban players without evidence",
          "Blackmail users into compliance",
          "Use exploits to gain evidence on suspected rule-breakers",
        ])}
      />
    ),
  },
];

export function Rules() {
  usePageTitle(PAGES["/rules"].title);
  return (
    <>
      <PageHero eyebrow="Rules" title="Few rules, all enforced." description="Open each section to see what's allowed. These rules apply only to the Minecraft server." />
    <div className="hn-container hn-container--narrow smp-page">
      <FaqAccordion items={SECTIONS} sections />
      <div className="hn-cta" style={{ marginTop: "var(--space-12)" }}>
        <div>
          <h2>Need more detail?</h2>
          <p>Join the Discord or check the FAQ for edge cases and clarifications.</p>
        </div>
        <div className="hn-cluster">
          <Button asChild variant="primary" leadingIcon={<DiscordIcon />}>
            <a href={DISCORD_URL}>Discord</a>
          </Button>
          <Button asChild leadingIcon={<CircleHelp />}>
            <Link to="/faq">FAQ</Link>
          </Button>
        </div>
      </div>
    </div>
    </>
  );
}
