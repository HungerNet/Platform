import { useAuth } from "@hungernet/auth";
import type { ProfileLink, ProfileLinkKind } from "@hungernet/types";
import {
  Button,
  Field,
  IconButton,
  Input,
  Markdown,
  SegmentedControl,
  Select,
  SettingsSection,
  Textarea,
  ToggleRow,
  useToast,
} from "@hungernet/ui";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { failure, type ProfileRecord } from "../lib";

export const MAX_LINKS = 8;
export const README_MAX = 10_000;

const KINDS: Array<{ value: ProfileLinkKind; label: string }> = [
  { value: "website", label: "Website" },
  { value: "github", label: "GitHub" },
  { value: "modrinth", label: "Modrinth" },
  { value: "discord", label: "Discord" },
  { value: "youtube", label: "YouTube" },
  { value: "x", label: "X" },
  { value: "bluesky", label: "Bluesky" },
  { value: "twitch", label: "Twitch" },
  { value: "other", label: "Other" },
];

const PLACEHOLDERS: Record<ProfileLinkKind, string> = {
  website: "https://example.com",
  github: "https://github.com/you",
  modrinth: "https://modrinth.com/user/you",
  discord: "https://discord.gg/invite",
  youtube: "https://youtube.com/@you",
  x: "https://x.com/you",
  bluesky: "https://bsky.app/profile/you",
  twitch: "https://twitch.tv/you",
  other: "https://",
};

/** Guess the kind from a pasted URL, so most people never touch the dropdown. */
export function guessKind(url: string): ProfileLinkKind | null {
  const host = (() => {
    try {
      return new URL(url).host.replace(/^www\./, "").toLowerCase();
    } catch {
      return "";
    }
  })();
  if (!host) return null;
  if (host === "github.com") return "github";
  if (host === "modrinth.com") return "modrinth";
  if (host === "discord.gg" || host.endsWith("discord.com")) return "discord";
  if (host === "youtube.com" || host === "youtu.be" || host.endsWith(".youtube.com")) return "youtube";
  if (host === "x.com" || host === "twitter.com") return "x";
  if (host === "bsky.app") return "bluesky";
  if (host === "twitch.tv" || host.endsWith(".twitch.tv")) return "twitch";
  return null;
}

const validUrl = (value: string) => /^https?:\/\/\S+$/i.test(value.trim());

function sameLinks(a: ProfileLink[], b: ProfileLink[]) {
  return JSON.stringify(a.map(({ kind, url, label }) => [kind, url, label ?? null])) ===
    JSON.stringify(b.map(({ kind, url, label }) => [kind, url, label ?? null]));
}

type SaveProps = { record: ProfileRecord; onSaved: (profile: ProfileRecord) => void };

export function LinksForm({ record, onSaved }: SaveProps) {
  const { client } = useAuth();
  const toast = useToast();
  const [links, setLinks] = useState<ProfileLink[]>(record.profile_links ?? []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const invalid = links.some((link) => !validUrl(link.url));
  const dirty = !sameLinks(links, record.profile_links ?? []);
  const update = (index: number, patch: Partial<ProfileLink>) =>
    setLinks((current) => current.map((link, at) => (at === index ? { ...link, ...patch } : link)));
  const move = (index: number, delta: number) =>
    setLinks((current) => {
      const next = [...current];
      const [item] = next.splice(index, 1);
      next.splice(index + delta, 0, item!);
      return next;
    });

  async function save(event: FormEvent) {
    event.preventDefault();
    if (invalid) return;
    setSaving(true);
    setError("");
    try {
      const payload = links.map((link) => ({ kind: link.kind, url: link.url.trim(), label: link.label?.trim() || null }));
      const profile = await client.patch<ProfileRecord>("/users/me", { profile_links: payload });
      onSaved(profile);
      setLinks(profile.profile_links);
      toast.success("Links saved");
    } catch (cause) {
      setError(failure(cause, "Couldn't save your links.") ?? "");
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsSection
      id="links"
      title="Links"
      description={`Up to ${MAX_LINKS}, shown with icons on your profile. Paste a URL and the type is picked for you.`}
    >
      <form className="hn-stack" onSubmit={save} noValidate>
        {links.length > 0 && (
          <ol className="account-links">
            {links.map((link, index) => (
              <li key={index}>
                <Select
                  aria-label="Link type"
                  value={link.kind}
                  onValueChange={(kind) => update(index, { kind })}
                  options={KINDS}
                />
                <Input
                  aria-label="URL"
                  type="url"
                  value={link.url}
                  placeholder={PLACEHOLDERS[link.kind]}
                  aria-invalid={link.url !== "" && !validUrl(link.url) ? true : undefined}
                  onChange={(event) => {
                    const url = event.target.value;
                    const guess = guessKind(url);
                    update(index, guess && (link.kind === "website" || link.kind === "other") ? { url, kind: guess } : { url });
                  }}
                />
                <Input
                  aria-label="Label (optional)"
                  value={link.label ?? ""}
                  placeholder="Label (optional)"
                  maxLength={40}
                  onChange={(event) => update(index, { label: event.target.value })}
                />
                <span className="account-links-actions">
                  <IconButton label="Move up" icon={<ArrowUp />} size="sm" disabled={index === 0} onClick={() => move(index, -1)} />
                  <IconButton
                    label="Move down"
                    icon={<ArrowDown />}
                    size="sm"
                    disabled={index === links.length - 1}
                    onClick={() => move(index, 1)}
                  />
                  <IconButton
                    label="Remove link"
                    icon={<Trash2 />}
                    size="sm"
                    onClick={() => setLinks((current) => current.filter((_, at) => at !== index))}
                  />
                </span>
              </li>
            ))}
          </ol>
        )}
        {invalid && <p className="hn-field-error">Links need to start with https:// (or http://).</p>}
        {error && <p className="hn-field-error">{error}</p>}
        <div className="hn-cluster">
          <Button
            type="button"
            variant="secondary"
            leadingIcon={<Plus />}
            disabled={links.length >= MAX_LINKS}
            onClick={() => setLinks((current) => [...current, { kind: "website", url: "", label: null }])}
          >
            Add link
          </Button>
          <Button type="submit" loading={saving} disabled={!dirty || invalid}>
            Save links
          </Button>
        </div>
      </form>
    </SettingsSection>
  );
}

export function ReadmeForm({ record, onSaved }: SaveProps) {
  const { client } = useAuth();
  const toast = useToast();
  const [text, setText] = useState(record.profile_readme ?? "");
  const [mode, setMode] = useState<"write" | "preview">("write");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dirty = text.trim() !== (record.profile_readme ?? "");

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const profile = await client.patch<ProfileRecord>("/users/me", { profile_readme: text.trim() || null });
      onSaved(profile);
      setText(profile.profile_readme ?? "");
      toast.success("About section saved");
    } catch (cause) {
      setError(failure(cause, "Couldn't save your About section.") ?? "");
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsSection
      id="about"
      title="About"
      description="A longer introduction at the top of your profile. Markdown works: headings, lists, links, code."
    >
      <form className="hn-stack" onSubmit={save}>
        <SegmentedControl
          aria-label="Editor mode"
          value={mode}
          onValueChange={setMode}
          options={[
            { value: "write", label: "Write" },
            { value: "preview", label: "Preview" },
          ]}
        />
        {mode === "write" ? (
          <Field label="About" hint={`${text.length.toLocaleString()} / ${README_MAX.toLocaleString()}`} error={error || undefined}>
            <Textarea
              value={text}
              rows={10}
              maxLength={README_MAX}
              placeholder={"## Hi, I'm …\n\nI make Minecraft mods and tools."}
              onChange={(event) => setText(event.target.value)}
            />
          </Field>
        ) : (
          <div className="account-readme-preview">
            {text.trim() ? <Markdown text={text} /> : <p className="hn-subtle">Nothing to preview yet.</p>}
          </div>
        )}
        <div className="hn-cluster">
          <Button type="submit" loading={saving} disabled={!dirty}>
            Save About
          </Button>
        </div>
      </form>
    </SettingsSection>
  );
}

type PrivacyKey = "show_presence" | "show_teams" | "show_starred";

const PRIVACY: Array<{ key: PrivacyKey; label: string; description: string }> = [
  {
    key: "show_presence",
    label: "Show my online status",
    description: "Off: your profile doesn't say whether you're online, and hides your custom status.",
  },
  { key: "show_teams", label: "Show my teams", description: "Off: your profile doesn't list the teams you're in." },
  {
    key: "show_starred",
    label: "Show projects I star",
    description: "Off: your Starred tab and stars in your activity are hidden.",
  },
];

export function PrivacySection({ record, onSaved }: SaveProps) {
  const { client } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState<PrivacyKey | null>(null);

  async function toggle(key: PrivacyKey, value: boolean) {
    setBusy(key);
    try {
      onSaved(await client.patch<ProfileRecord>("/users/me", { [key]: value }));
    } catch (cause) {
      const message = failure(cause, "Couldn't change that setting.");
      if (message) toast.error(message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <SettingsSection
      id="privacy"
      title="Profile privacy"
      description="What your public profile shows. Your projects and team pages stay public either way."
    >
      <div className="hn-stack" style={{ gap: "var(--space-2)" }}>
        {PRIVACY.map((item) => (
          <ToggleRow
            key={item.key}
            control="switch"
            label={item.label}
            description={item.description}
            checked={record[item.key]}
            disabled={busy === item.key}
            onCheckedChange={(value) => void toggle(item.key, value)}
          />
        ))}
      </div>
    </SettingsSection>
  );
}
