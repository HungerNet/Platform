import { Markdown, PageHeader, usePageTitle } from "@hungernet/ui";
import { useLinkedPart } from "../components";
import { PAGES } from "../sitePages";
import guide from "./antivirus.md?raw";

export function Antivirus() {
  usePageTitle(PAGES["/antivirus"].title);
  useLinkedPart();
  return (
    <div className="hn-container hn-container--narrow vg-page">
      <PageHeader
        title="Antivirus and download warnings"
        description="Your browser, Windows or your antivirus may warn you about Vigil, or stop it. This guide says why, how to make sure that you have the real Vigil, and what to click on each screen."
      />
      <Markdown text={guide} anchors />
    </div>
  );
}
