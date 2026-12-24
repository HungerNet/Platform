import { describe, expect, it } from "vitest";
import { llmsText } from "../src/llms";
import type { SiteInfo } from "../src/pages";
import { injectMeta } from "../src/preview";
import { pageSchema, schemaScript } from "../src/schema";

const SITE: SiteInfo = {
  name: "Site",
  origin: "https://site.test",
  image: "/i.png",
  pages: {
    "/": { title: "Home", description: "The start.", schema: [{ "@type": "Organization", name: "Us" }] },
    "/tools": { title: "Free tools · Site", description: "All tools.", name: "Tools" },
    "/tools/a/b": { title: "A [b] · Site", description: "Does b.", schema: [{ "@type": "WebApplication", name: "B" }] },
  },
};
const parse = (html: string) => JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1]);

describe("structured data", () => {
  it("can't end its script, and leaves out what isn't known", () => {
    const script = schemaScript([{ "@type": "Person", name: "</script><b>", image: null, url: undefined, description: "" }]);
    expect(script.match(/<\/script>/g)).toHaveLength(1);
    expect(parse(script)).toEqual({ "@context": "https://schema.org", "@graph": [{ "@type": "Person", name: "</script><b>" }] });
  });

  it("says where a page is and what's on it", () => {
    expect(pageSchema(SITE, "/").map((thing) => thing["@type"])).toEqual(["WebSite", "Organization"]);
    const [crumbs, tool] = pageSchema(SITE, "/tools/a/b");
    // /tools/a isn't a page.
    expect(crumbs.itemListElement).toEqual([
      { "@type": "ListItem", position: 1, name: "Site", item: "https://site.test/" },
      { "@type": "ListItem", position: 2, name: "Tools", item: "https://site.test/tools" },
      { "@type": "ListItem", position: 3, name: "A [b]", item: "https://site.test/tools/a/b" },
    ]);
    expect(tool).toEqual({ "@type": "WebApplication", name: "B", url: "https://site.test/tools/a/b", description: "Does b." });
  });

  it("replaces what the page had, or keeps it", () => {
    const meta = { title: "T", description: "D", url: "https://site.test/x" };
    const built = injectMeta("<head>\n  </head>", { ...meta, schema: [{ "@type": "A" }] });
    expect(parse(injectMeta(built, meta))["@graph"]).toEqual([{ "@type": "A" }]);
    const again = injectMeta(built, { ...meta, schema: [{ "@type": "B" }] });
    expect(again.match(/ld\+json/g)).toHaveLength(1);
    expect(parse(again)["@graph"]).toEqual([{ "@type": "B" }]);
  });
});

it("writes llms.txt", () => {
  expect(llmsText(SITE)).toBe("# Site\n\n> The start.\n\n## Pages\n\n- [Tools](https://site.test/tools): All tools.\n- [A b](https://site.test/tools/a/b): Does b.\n");
});
