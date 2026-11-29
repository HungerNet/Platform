import { useState, type CSSProperties } from "react";
import { FileUpload, GlassButton, GlassCard } from "@hungernet/ui/components";
import { useAuth } from "@hungernet/auth";
import type { ProfileGradient } from "@hungernet/types";

type Mode = "default" | "image" | "gradient";

const DEFAULT_GRADIENT: ProfileGradient = { start: "#f04452", end: "#143549" };

/**
 * Public profile banner customization. An uploaded image and a two-colour gradient are
 * mutually exclusive: saving one clears the other (enforced by the API as well).
 */
export function ProfileAppearance({
  backgroundUrl,
  gradient,
  onChange,
}: {
  backgroundUrl: string | null;
  gradient: ProfileGradient | null;
  onChange: (patch: { profile_background_url: string | null; profile_gradient: ProfileGradient | null }) => void;
}) {
  const { client } = useAuth();
  const [mode, setMode] = useState<Mode>(backgroundUrl ? "image" : gradient ? "gradient" : "default");
  const [draft, setDraft] = useState<ProfileGradient>(gradient ?? DEFAULT_GRADIENT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(success);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update your profile background.");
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
    setNotice("Background image saved.");
  }

  const removeImage = () =>
    run(async () => {
      await client.delete("/users/me/profile-background");
      onChange({ profile_background_url: null, profile_gradient: null });
    }, "Background image removed.");

  const saveGradient = () =>
    run(async () => {
      const profile = await client.patch<{ profile_gradient: ProfileGradient | null }>("/users/me", {
        profile_gradient: draft,
      });
      onChange({ profile_background_url: null, profile_gradient: profile.profile_gradient });
    }, "Gradient saved.");

  const resetToDefault = () =>
    run(async () => {
      if (backgroundUrl) await client.delete("/users/me/profile-background");
      if (gradient) await client.patch("/users/me", { profile_gradient: null });
      onChange({ profile_background_url: null, profile_gradient: null });
    }, "Using the default banner.");

  const previewStyle: CSSProperties =
    mode === "image" && backgroundUrl
      ? { backgroundImage: `url("${backgroundUrl}")` }
      : mode === "gradient"
        ? { backgroundImage: `linear-gradient(120deg, ${draft.start}, ${draft.end})` }
        : {};

  return (
    <GlassCard className="settings-card profile-appearance">
      <div className="settings-card-heading">
        <div>
          <h2>Profile background</h2>
          <p className="muted">Shown behind the banner of your public profile. Use an image or a two-colour gradient.</p>
        </div>
      </div>

      <div className="segmented" role="tablist" aria-label="Background type">
        {(["default", "image", "gradient"] as const).map((option) => (
          <button
            key={option}
            type="button"
            role="tab"
            aria-selected={mode === option}
            className={`segmented-option${mode === option ? " is-active" : ""}`}
            onClick={() => setMode(option)}
          >
            {option === "default" ? "Default" : option === "image" ? "Image" : "Gradient"}
          </button>
        ))}
      </div>

      <div className={`profile-appearance-preview is-${mode}`} style={previewStyle} aria-label="Banner preview" role="img" />

      {mode === "image" && (
        <div className="profile-appearance-controls">
          <FileUpload
            id="profile-background"
            accept="image/png,image/jpeg,image/webp,image/gif"
            disabled={busy}
            maxSizeBytes={8 * 1024 * 1024}
            hint={`PNG, JPEG, WebP, or GIF · up to 8 MB${gradient ? " · replaces your gradient" : ""}`}
            onUpload={upload}
          />
          {backgroundUrl && (
            <GlassButton variant="secondary" size="sm" disabled={busy} onClick={() => void removeImage()}>
              Remove image
            </GlassButton>
          )}
        </div>
      )}

      {mode === "gradient" && (
        <div className="profile-appearance-controls">
          {(["start", "end"] as const).map((stop) => (
            <label key={stop} className="color-field">
              <span>{stop === "start" ? "Primary color" : "Secondary color"}</span>
              <span className="color-field-input">
                <input
                  type="color"
                  value={draft[stop]}
                  onChange={(event) => setDraft((current) => ({ ...current, [stop]: event.target.value }))}
                />
                <code>{draft[stop].toUpperCase()}</code>
              </span>
            </label>
          ))}
          <GlassButton variant="primary" size="sm" disabled={busy} onClick={() => void saveGradient()}>
            {backgroundUrl ? "Use gradient instead of image" : "Save gradient"}
          </GlassButton>
        </div>
      )}

      {mode === "default" && (backgroundUrl || gradient) && (
        <div className="profile-appearance-controls">
          <GlassButton variant="secondary" size="sm" disabled={busy} onClick={() => void resetToDefault()}>
            Restore default banner
          </GlassButton>
        </div>
      )}

      {notice && <p role="status" className="account-security-notice">{notice}</p>}
      {error && <p role="alert" className="site-error">{error}</p>}
    </GlassCard>
  );
}
