import type { Compatibility } from "@hungernet/types";
import { useState } from "react";
import { Link } from "react-router-dom";

/** Versions shown at first; a mod can have dozens. */
const SHOWN = 8;

/** The mod loaders and Minecraft versions of a project, in its sidebar. Each leads to the others that have it. */
export function WorksWith({ compatibility }: { compatibility: Compatibility | null | undefined }) {
  const [all, setAll] = useState(false);
  if (!compatibility) return null;
  const { loaders, game_versions: versions } = compatibility;
  const shown = all ? versions : versions.slice(0, SHOWN);
  return (
    <section aria-labelledby="works-with">
      <h2 id="works-with" className="hn-eyebrow">
        Works with
      </h2>
      <div className="hn-stack" style={{ gap: "var(--space-3)" }}>
        {loaders.length > 0 && (
          <div className="hn-cluster" style={{ gap: 6 }}>
            {loaders.map(({ key, name }) => (
              <Link key={key} to={`/projects?loader=${key}`} className="hn-badge">
                {name}
              </Link>
            ))}
          </div>
        )}
        {versions.length > 0 && (
          <div className="hn-cluster" style={{ gap: 6 }}>
            {shown.map((version) => (
              <Link key={version} to={`/projects?version=${version}`} className="hn-badge" aria-label={`Minecraft ${version}`}>
                {version}
              </Link>
            ))}
            {versions.length > shown.length && (
              <button type="button" className="hn-badge" onClick={() => setAll(true)}>
                {versions.length - shown.length} older
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
