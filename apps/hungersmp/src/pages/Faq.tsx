import { Button, DiscordIcon, FaqAccordion, usePageTitle } from "@hungernet/ui";
import { PageHero } from "../components/PageHero";
import { BookOpen } from "lucide-react";
import { Link } from "react-router-dom";
import { DISCORD_URL, SERVER_ADDRESS } from "../server";
import { PAGES } from "../sitePages";

const FAQS = [
  { question: "How do I join?", answer: `Add ${SERVER_ADDRESS} to your server list and connect.` },
  {
    question: "Is it modded?",
    answer:
      "Yes, on the server. The biggest is our own mod, Feast & Famine; the others are small vanilla+ mods. You can join with a normal client. Some Fabric client mods are recommended but not required.",
  },
  {
    question: "What is Feast & Famine?",
    answer: (
      <>
        Our own mod. The whole server shares one world that moves between plenty, balance, three stages of famine and Blight. The worse it gets, the hungrier you are,
        and the better the drops. <Link to="/feast-and-famine">Timings and drops</Link> shows the server's current settings.
      </>
    ),
  },
  {
    question: "How do I know what the world is like right now?",
    answer: "The server announces every change. In the game, /faf state shows it at any time, and so does the Feast & Famine page here.",
  },
  { question: "Is griefing allowed?", answer: "Yes. This is an anarchy server. Players are free to grief, steal, and kill each other." },
  { question: "Are there resets?", answer: "Yes. Each season introduces new worldgen and enhanced features." },
];

export function Faq() {
  usePageTitle(PAGES["/faq"].title);
  return (
    <>
      <PageHero eyebrow="FAQ" title="Common questions" description="If yours isn't here, ask on the Discord." />
    <div className="hn-container hn-container--narrow smp-page">
      <FaqAccordion items={FAQS} />
      <div className="hn-cta" style={{ marginTop: "var(--space-12)" }}>
        <div>
          <h2>Still have questions?</h2>
          <p>Join the Discord or browse the docs for more detail.</p>
        </div>
        <div className="hn-cluster">
          <Button asChild variant="primary" leadingIcon={<DiscordIcon />}>
            <a href={DISCORD_URL}>Discord</a>
          </Button>
          <Button asChild leadingIcon={<BookOpen />}>
            <a href="https://docs.hungersmp.com">Docs</a>
          </Button>
        </div>
      </div>
    </div>
    </>
  );
}
