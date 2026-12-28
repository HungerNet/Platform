import { fetchGameVersions } from "@hungernet/api-client";
import { useLoader } from "@hungernet/auth";
import { Button } from "@hungernet/ui";
import { useId, useState } from "react";

/** Versions shown at first: about two years of them. */
const SHOWN = 16;
const byNumber = (a: string, b: string) => b.localeCompare(a, "en", { numeric: true });

/** Chooses Minecraft versions from every release there is. */
export function VersionPicker({ value, known, onChange }: { value: string[]; /** Those to offer when the full list can't be loaded. */ known: string[]; onChange: (value: string[]) => void }) {
  const id = useId();
  const releases = useLoader(["game-versions"], (signal) => fetchGameVersions(signal));
  const [all, setAll] = useState(false);
  const versions = [...new Set([...(releases.data ?? known), ...value])].sort(byNumber);
  // What is chosen is always there, however old.
  const shown = all ? versions : versions.filter((version, index) => index < SHOWN || value.includes(version));
  return (
    <div className="hn-field">
      <span id={id} className="hn-label">
        Minecraft versions
      </span>
      <div className="hub-tag-picker" role="group" aria-labelledby={id}>
        {shown.map((version) => {
          const on = value.includes(version);
          return (
            <button
              key={version}
              type="button"
              aria-pressed={on}
              className="hub-tag-toggle"
              onClick={() => onChange(on ? value.filter((item) => item !== version) : [...value, version])}
            >
              {version}
            </button>
          );
        })}
        {!all && versions.length > shown.length && (
          <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
            {versions.length - shown.length} older
          </Button>
        )}
      </div>
    </div>
  );
}
