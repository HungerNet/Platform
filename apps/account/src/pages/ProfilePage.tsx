import { useEffect, useState } from "react";
import { FileUpload, GlassButton, GlassCard, InputBox } from "@hungernet/ui/components";
import { ApiClientError, profileUrl } from "@hungernet/api-client";
import { SudoCancelledError, useAuth, useSudo } from "@hungernet/auth";
import type { ProfileGradient } from "@hungernet/types";
import { SettingsLayout } from "../components/SettingsLayout";
import { PresenceSettings } from "../components/PresenceSettings";
import { ProfileAppearance } from "../components/ProfileAppearance";

export interface ProfileRecord {
  username: string;
  email: string | null;
  display_name: string;
  bio: string | null;
  avatar_url: string | null;
  profile_background_url: string | null;
  profile_gradient: ProfileGradient | null;
}

export function ProfilePage() {
  const { client, updateUser } = useAuth();
  const { withSudo } = useSudo();
  const [record, setRecord] = useState<ProfileRecord | null>(null);
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [bio, setBio] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const apply = (profile: ProfileRecord) => {
    setRecord(profile);
    setUsername(profile.username);
    setEmail(profile.email ?? "");
    setDisplayName(profile.display_name);
    setBio(profile.bio ?? "");
    updateUser({
      username: profile.username,
      displayName: profile.display_name,
      avatarUrl: profile.avatar_url,
    });
  };

  useEffect(() => {
    void client
      .get<ProfileRecord>("/users/me")
      .then(apply)
      .catch(() => setError("Could not load your profile."))
      .finally(() => setLoading(false));
  }, [client]);

  const savedUsername = record?.username ?? "";
  const usernameChanged = username !== savedUsername;
  const emailChanged = (email.trim().toLowerCase() || null) !== (record?.email ?? null);
  const usernameError =
    usernameChanged && !/^[a-z0-9_]{1,64}$/.test(username)
      ? "Use lowercase letters, numbers, and underscores only."
      : "";

  async function saveProfile() {
    setSaving(true);
    setNotice("");
    setError("");
    try {
      const updates: Record<string, string | null> = { display_name: displayName, bio: bio || null };
      if (usernameChanged) updates.username = username;
      if (emailChanged && email.trim()) updates.email = email.trim();
      const profile = await withSudo(
        () => client.patch<ProfileRecord>("/users/me", updates),
        "Changing your email address is a sensitive action.",
      );
      apply(profile);
      setNotice(
        usernameChanged && profile.username !== username
          ? `That username is taken, so you are @${profile.username}.`
          : "Profile saved.",
      );
    } catch (cause) {
      if (cause instanceof SudoCancelledError) setError("Email change cancelled. Other changes were not saved.");
      else
        setError(
          cause instanceof ApiClientError && cause.status === 409
            ? "That username or email is already in use."
            : cause instanceof Error
              ? cause.message
              : "Could not save your profile.",
        );
    } finally {
      setSaving(false);
    }
  }

  async function uploadAvatar(file: File, onProgress: (percent: number) => void) {
    const result = await client.request<{ avatar_url: string }>("/users/me/avatar", {
      method: "POST",
      body: file,
      headers: { "Content-Type": file.type },
      onUploadProgress: onProgress,
    });
    setRecord((current) => current && { ...current, avatar_url: result.avatar_url });
    updateUser({ avatarUrl: result.avatar_url });
    setNotice("Profile picture updated.");
  }

  return (
    <SettingsLayout
      title="Profile settings"
      actions={
        <div className="settings-layout-actions">
          {record && (
            <GlassButton href={profileUrl(record.username)} variant="ghost" size="sm">
              View public profile
            </GlassButton>
          )}
          <GlassButton
            variant="primary"
            size="sm"
            onClick={() => void saveProfile()}
            disabled={loading || saving || Boolean(usernameError)}
          >
            {saving ? "Saving…" : "Save profile"}
          </GlassButton>
        </div>
      }
    >
      <div className="settings-stack">
        {loading && <p role="status">Loading profile…</p>}
        {error && <p role="alert" className="site-error">{error}</p>}
        {notice && <p role="status" className="account-security-notice">{notice}</p>}

        <GlassCard className="settings-card">
          <div className="input-row">
            <div className="input-field">
              <label htmlFor="profile-display-name">Display name</label>
              <InputBox id="profile-display-name" value={displayName} onChange={setDisplayName} placeholder="Display name" maxLength={120} />
            </div>
            <div className="input-field">
              <label htmlFor="profile-username">Username</label>
              <InputBox
                id="profile-username"
                value={username}
                onChange={(value) => setUsername(value.toLowerCase())}
                placeholder="username"
                maxLength={64}
                pattern="[a-z0-9_]+"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={Boolean(usernameError)}
              />
              {usernameError ? (
                <span className="site-error" role="alert">{usernameError}</span>
              ) : (
                <span className="site-meta">If it is taken, a number is added (e.g. {username || "name"}2).</span>
              )}
            </div>
            <div className="input-field">
              <label htmlFor="profile-email">Email address</label>
              <InputBox id="profile-email" type="email" autoComplete="email" value={email} onChange={setEmail} placeholder="you@example.com" />
              <span className="site-meta">Changing your email asks you to confirm your identity (sudo mode).</span>
            </div>
          </div>
        </GlassCard>

        <GlassCard className="settings-card">
          <div className="settings-card-grid">
            <div className="input-field">
              <label htmlFor="profile-bio">Bio</label>
              <textarea
                id="profile-bio"
                className="input-box"
                value={bio}
                maxLength={500}
                onChange={(event) => setBio(event.target.value)}
                rows={6}
              />
            </div>
            <div className="input-field">
              <label htmlFor="profile-avatar">Profile picture</label>
              <div className="profile-avatar-upload">
                {record?.avatar_url ? (
                  <img src={record.avatar_url} alt="Your current profile avatar" />
                ) : (
                  <span aria-hidden="true">{displayName.slice(0, 1).toUpperCase() || "?"}</span>
                )}
                <FileUpload
                  id="profile-avatar"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  disabled={loading || saving}
                  maxSizeBytes={5 * 1024 * 1024}
                  hint="PNG, JPEG, WebP, or GIF · up to 5 MB"
                  onUpload={uploadAvatar}
                />
              </div>
            </div>
          </div>
        </GlassCard>

        <PresenceSettings />

        {record && (
          <ProfileAppearance
            backgroundUrl={record.profile_background_url}
            gradient={record.profile_gradient}
            onChange={(patch) => setRecord((current) => current && { ...current, ...patch })}
          />
        )}
      </div>
    </SettingsLayout>
  );
}
