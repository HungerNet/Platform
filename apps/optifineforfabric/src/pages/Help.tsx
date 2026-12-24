import { Button, DiscordIcon, FaqAccordion, GithubIcon, usePageTitle } from "@hungernet/ui";
import { PageHero } from "../components/Showcase";
import { DISCORD_URL, GITHUB_URL } from "../project";
import { PAGES } from "../sitePages";

const FAQS = [
  {
    question: "Is this an official OptiFine port?",
    answer:
      "No. OptiFine for Fabric is an independent project that replicates OptiFine's functionality using native Fabric mods (Sodium, Iris, Continuity, etc.). It is not affiliated with sp614x or the official OptiFine team.",
  },
  {
    question: "Does it support OptiFine shader packs?",
    answer:
      "Yes. Iris, the shader engine bundled with this pack, was designed to support OptiFine-format shader packs. Most popular packs (BSL, Complementary, Sildurs, etc.) work out of the box.",
  },
  { question: "Is it free?", answer: "Yes, completely. All mods included in OptiFine for Fabric are free and open source." },
  {
    question: "How do I install shaders?",
    answer:
      "Launch Minecraft with the pack installed, open Options → Video Settings → Shader Packs, and select Open Shader Pack Folder. Drop your .zip shader pack in, select it in the list, and apply. No restart required.",
  },
  { question: "Does it work on macOS and Linux?", answer: "Yes. The pack is platform-independent and runs wherever Fabric Loader runs." },
  {
    question: "How much faster is it compared to vanilla?",
    answer:
      "Results vary by hardware, but most players see 5-8× higher FPS at equivalent settings. Lower-end and integrated graphics benefit the most.",
  },
  {
    question: "Where do I report bugs?",
    answer: "Open an issue on GitHub. Include your Minecraft version, Fabric Loader version, and the relevant part of your crash report or latest.log.",
  },
];

export function Help() {
  usePageTitle(PAGES["/help"].title);
  return (
    <>
      <PageHero eyebrow="Help" title="FAQ" description="Answers to the most common questions about OptiFine for Fabric." />
    <div className="hn-container hn-container--narrow off-page">
      <FaqAccordion items={FAQS} />
      <div className="hn-cta" style={{ marginTop: "var(--space-12)" }}>
        <div>
          <h2>Still have questions?</h2>
          <p>Join the Discord or browse the GitHub repository.</p>
        </div>
        <div className="hn-cluster">
          <Button asChild variant="primary" leadingIcon={<DiscordIcon />}>
            <a href={DISCORD_URL}>Discord</a>
          </Button>
          <Button asChild leadingIcon={<GithubIcon />}>
            <a href={GITHUB_URL}>GitHub</a>
          </Button>
        </div>
      </div>
    </div>
    </>
  );
}
