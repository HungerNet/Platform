import { useAuth } from "@hungernet/auth";
import type { ProfileGradient } from "@hungernet/types";
import {
  Button,
  ErrorState,
  Field,
  FileUpload,
  Input,
  PageHeader,
  SegmentedControl,
  SettingsSection,
  Skeleton,
  ThemeSegmented,
  usePageTitle,
  useToast,
} from "@hungernet/ui";
import { useEffect, useState, type CSSProperties } from "react";
import { failure, type ProfileRecord } from "../lib";

type BannerMode = "default" | "image" | "gradient";

const DEFAULT_GRADIENT: ProfileGradient = { start: "#3b82f6", end: "#18181b" };
const SWATCHES = [
  "#f97316",
  "#ef4444",
  "#ec4899",
  "#a855f7",
  "#6366f1",
  "#3b82f6",
  "#06b6d4",
  "#10b981",
  "#84cc16",
  "#eab308",
  "#71717a",
  "#18181b",
];
const HEX = /^#[0-9a-fA-F]{6}$/;

export function AppearancePage() {
  usePageTitle("Appearance", "HungerNet Account");
  const { client } = useAuth();
  const [record, setRecord] = useState<ProfileRecord | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);

  const load = () => {
    setLoadError(null);
    client
      .get<ProfileRecord>("/users/me")
      .then(setRecord)
      .catch((cause: unknown) => setLoadError(cause));
  };
  useEffect(load, [client]);

  return (
    <>
      <PageHeader title="Appearance" description="Theme for HungerNet, Account and Admin, and your public profile banner." />
      <SettingsSection
        title="Theme"
        description="Follows your device by default. Applies to hungernet.dev, Account and Admin on this browser."
      >
        <ThemeSegmented />
      </SettingsSection>
      {loadError ? (
        <ErrorState error={loadError} onRetry={load} bordered />
      ) : record ? (
        <>
          <BannerSection
            record={record}
            onChange={(patch) => setRecord((current) => current && { ...current, ...patch })}
          />
          <AccentSection record={record} onSaved={setRecord} />
        </>
      ) : (
        <SettingsSection title="Profile banner">
          <Skeleton height={140} />
        </SettingsSection>
      )}
    </>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const [text, setText] = useState(value.toUpperCase());
  useEffect(() => setText(value.toUpperCase()), [value]);
  return (
    <Field label={label} error={HEX.test(text) ? undefined : "Use a six-digit hex colour, e.g. #3B82F6."}>
      <div className="hn-stack" style={{ gap: "var(--space-2)" }}>
        <Input
          mono
          value={text}
          maxLength={7}
          icon={<span className="account-swatch account-swatch--inline" style={{ background: value }} />}
          onChange={(event) => {
            const next = event.target.value.startsWith("#") ? event.target.value : `#${event.target.value}`;
            setText(next.toUpperCase());
            if (HEX.test(next)) onChange(next.toLowerCase());
          }}
        />
        <div className="account-swatches" role="group" aria-label={`${label} presets`}>
          {SWATCHES.map((swatch) => (
            <button
              key={swatch}
              type="button"
              className="account-swatch"
              style={{ background: swatch }}
              aria-label={swatch}
              aria-pressed={swatch === value.toLowerCase()}
              onClick={() => onChange(swatch)}
            />
          ))}
        </div>
      </div>
    </Field>
  );
}

/** The profile accent: avatar ring, badges, tab underline, links on hover. */
function AccentSection({ record, onSaved }: { record: ProfileRecord; onSaved: (profile: ProfileRecord) => void }) {
  const { client } = useAuth();
  const toast = useToast();
  const fallback = record.profile_gradient?.start ?? null;
  const [draft, setDraft] = useState(record.accent_color ?? fallback ?? "#3b82f6");
  const [busy, setBusy] = useState(false);

  async function save(accent: string | null) {
    setBusy(true);
    try {
      const profile = await client.patch<ProfileRecord>("/users/me", { accent_color: accent });
      onSaved(profile);
      if (!accent) setDraft(profile.profile_gradient?.start ?? "#3b82f6");
      toast.success(accent ? "Accent colour saved" : "Accent colour reset");
    } catch (cause) {
      const message = failure(cause, "Couldn't save the accent colour.");
      if (message) toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsSection
      title="Profile accent"
      description={
        record.accent_color
          ? "Colours your avatar ring, badges and tabs on your public profile."
          : fallback
            ? "Not set, so your profile uses your banner's first colour."
            : "Not set, so your profile uses neutral colours."
      }
    >
      <div className="hn-stack">
        <div className="account-accent-preview" style={{ ["--preview-accent" as string]: draft } as CSSProperties}>
          <span className="account-accent-avatar" aria-hidden="true" />
          <span className="account-accent-badge">Early member</span>
          <span className="account-accent-tab">Overview</span>
        </div>
        <ColorField label="Accent colour" value={draft} onChange={setDraft} />
        <div className="hn-cluster">
          <Button
            loading={busy}
            disabled={!HEX.test(draft) || draft.toLowerCase() === record.accent_color}
            onClick={() => void save(draft.toLowerCase())}
          >
            Save accent
          </Button>
          {record.accent_color && (
            <Button variant="ghost" disabled={busy} onClick={() => void save(null)}>
              {fallback ? "Use banner colour" : "Remove accent"}
            </Button>
          )}
        </div>
      </div>
    </SettingsSection>
  );
}

function BannerSection({
  record,
  onChange,
}: {
  record: ProfileRecord;
  onChange: (patch: Pick<ProfileRecord, "profile_background_url" | "profile_gradient">) => void;
}) {
  const { client } = useAuth();
  const toast = useToast();
  const backgroundUrl = record.profile_background_url;
  const gradient = record.profile_gradient;
  const [mode, setMode] = useState<BannerMode>(backgroundUrl ? "image" : gradient ? "gradient" : "default");
  const [draft, setDraft] = useState<ProfileGradient>(gradient ?? DEFAULT_GRADIENT);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(success);
    } catch (cause) {
      toast.error("Couldn't update your banner", failure(cause, "Please try again.") ?? undefined);
    } finally {
      setBusy(false);
    }
  };

  async function upload(file: File, onProgress: (percent: number) => void) {
    const result = await client.request<{ profile_background_url: string }>("/users/me/profile-background", {
      method: "POST",
      body: file,
      headers: { "Content-Type": file.type },
      onUploadProgress: onProgress,
    });
    onChange({ profile_background_url: result.profile_background_url, profile_gradient: null });
    toast.success("Banner image saved");
  }

  const preview: CSSProperties =
    mode === "image" && backgroundUrl
      ? { backgroundImage: `url("${backgroundUrl}")` }
      : mode === "gradient"
        ? { backgroundImage: `linear-gradient(120deg, ${draft.start}, ${draft.end})` }
        : {};

  return (
    <SettingsSection
      title="Profile banner"
      description="Shown at the top of your public profile. Use an image or a two-colour gradient."
    >
      <SegmentedControl
        aria-label="Banner type"
        value={mode}
        onValueChange={setMode}
        options={[
          { value: "default", label: "Default" },
          { value: "image", label: "Image" },
          { value: "gradient", label: "Gradient" },
        ]}
      />
      <div className="account-banner-preview" data-mode={mode} style={preview} role="img" aria-label="Banner preview" />
      {mode === "image" && (
        <>
          <FileUpload
            id="profile-background"
            accept="image/png,image/jpeg,image/webp,image/gif"
            disabled={busy}
            maxSizeBytes={8 * 1024 * 1024}
            hint={`PNG, JPEG, WebP or GIF up to 8 MB${gradient ? "; replaces your gradient" : ""}`}
            onUpload={upload}
          />
          {backgroundUrl && (
            <div>
              <Button
                variant="danger-soft"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await client.delete("/users/me/profile-background");
                    onChange({ profile_background_url: null, profile_gradient: null });
                  }, "Banner image removed")
                }
              >
                Remove image
              </Button>
            </div>
          )}
        </>
      )}
      {mode === "gradient" && (
        <>
          <div className="hn-grid" style={{ "--grid-min": "14rem" } as CSSProperties}>
            <ColorField label="Start colour" value={draft.start} onChange={(start) => setDraft((d) => ({ ...d, start }))} />
            <ColorField label="End colour" value={draft.end} onChange={(end) => setDraft((d) => ({ ...d, end }))} />
          </div>
          <div className="hn-cluster" style={{ justifyContent: "flex-end" }}>
            <Button
              variant="primary"
              loading={busy}
              onClick={() =>
                void run(async () => {
                  const profile = await client.patch<ProfileRecord>("/users/me", { profile_gradient: draft });
                  onChange({ profile_background_url: null, profile_gradient: profile.profile_gradient });
                }, "Gradient saved")
              }
            >
              {backgroundUrl ? "Use gradient instead of image" : "Save gradient"}
            </Button>
          </div>
        </>
      )}
      {mode === "default" && (backgroundUrl || gradient) && (
        <div>
          <Button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                if (backgroundUrl) await client.delete("/users/me/profile-background");
                if (gradient) await client.patch("/users/me", { profile_gradient: null });
                onChange({ profile_background_url: null, profile_gradient: null });
              }, "Using the default banner")
            }
          >
            Restore default banner
          </Button>
        </div>
      )}
    </SettingsSection>
  );
}
