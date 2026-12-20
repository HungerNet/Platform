import { Aurora } from "@hungernet/ui";
import type { ReactNode } from "react";

/** Header band for the inner pages: same night sky as the home hero, smaller. */
export function PageHero({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <section className="smp-page-hero">
      <Aurora grid />
      <div className="hn-container hn-hero-enter smp-page-hero-inner">
        <span className="smp-label">{eyebrow}</span>
        <h1 className="smp-gradient-title">{title}</h1>
        <p>{description}</p>
        {actions && <div className="smp-page-hero-actions">{actions}</div>}
      </div>
    </section>
  );
}
