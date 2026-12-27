import { settingsUrl } from "@hungernet/api-client";
import { Button, Markdown, usePageTitle } from "@hungernet/ui";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Link, NavLink } from "react-router-dom";
import { PageHero } from "../../components/PageHero";
import { PAGES } from "../../sitePages";
import { GUIDES, type GuidePath } from "./guides";

export function Guide({ path }: { path: GuidePath }) {
  usePageTitle(PAGES[path].title);
  const index = GUIDES.findIndex((guide) => guide.path === path);
  const guide = GUIDES[index];
  const [before, after] = [GUIDES[index - 1], GUIDES[index + 1]];
  return (
    <>
      <PageHero eyebrow={`HungerAPI, guide ${index + 1} of ${GUIDES.length}`} title={guide.title} description={guide.summary} />
      <div className="hn-container smp-page smp-docs">
        <nav className="smp-docs-nav" aria-label="Guides">
          <Link to="/api">Overview</Link>
          <ol>
            {GUIDES.map((item) => (
              <li key={item.path}>
                <NavLink to={item.path}>{item.title}</NavLink>
              </li>
            ))}
          </ol>
          <a href={settingsUrl("hungerapi")}>Your tokens</a>
        </nav>
        <article className="smp-docs-text">
          <Markdown text={guide.text} />
          <div className="smp-docs-turn">
            {before ? (
              <Button asChild variant="ghost" leadingIcon={<ArrowLeft />}>
                <Link to={before.path}>{before.title}</Link>
              </Button>
            ) : (
              <span />
            )}
            {after && (
              <Button asChild trailingIcon={<ArrowRight />}>
                <Link to={after.path}>{after.title}</Link>
              </Button>
            )}
          </div>
        </article>
      </div>
    </>
  );
}
