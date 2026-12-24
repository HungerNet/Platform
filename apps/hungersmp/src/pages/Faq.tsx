import { Button, DiscordIcon, FaqAccordion, usePageTitle } from "@hungernet/ui";
import { PageHero } from "../components/PageHero";
import { BookOpen } from "lucide-react";
import { DISCORD_URL, SERVER_ADDRESS } from "../server";
import { PAGES } from "../sitePages";

const FAQS = [
  { question: "How do I join?", answer: `Add ${SERVER_ADDRESS} to your server list and connect.` },
  {
    question: "Is it modded?",
    answer: "Slightly: there are a few vanilla+ mods. You may install additional Fabric client mods. These are recommended but not required.",
  },
  { question: "Is griefing allowed?", answer: "Yes. This is an anarchy server. Players are free to grief, steal, and kill each other." },
  { question: "Are there resets?", answer: "Yes. Each season introduces new worldgen and enhanced features." },
];

export function Faq() {
  usePageTitle(PAGES["/faq"].title);
  return (
    <>
      <PageHero eyebrow="FAQ" title="Questions, answered." description="Answers to the most common questions about the Hunger SMP." />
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
