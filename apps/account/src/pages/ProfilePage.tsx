import { ApiClientError, profileUrl } from "@hungernet/api-client";
import { useAuth, useSudo } from "@hungernet/auth";
import type { PresenceState, PresenceStatus } from "@hungernet/types";
import {
  Avatar,
  Button,
  Card,
  ErrorState,
  Field,
  Input,
  PageHeader,
  PRESENCE_OPTIONS,
  PresenceIndicator,
  RadioCards,
  Select,
  SettingsSection,
  Skeleton,
  Textarea,
  usePageTitle,
  useToast,
} from "@hungernet/ui";
import { ArrowUpRight } from "lucide-react";
import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { AvatarCropper } from "../components/AvatarCropper";
import { failure, type ProfileRecord } from "../lib";
import { LinksForm, PrivacySection, ReadmeForm } from "./ProfileExtras";

const INVISIBLE_DURATIONS = [
  { value: "60", label: "For 1 hour" },
  { value: "120", label: "For 2 hours" },
  { value: "240", label: "For 4 hours" },
  { value: "480", label: "For 8 hours" },
  { value: "forever", label: "Until I turn it off" },
] as const;
type InvisibleDuration = (typeof INVISIBLE_DURATIONS)[number]["value"];
const CUSTOM_STATUS_MAX = 128;

export function ProfilePage() {
  usePageTitle("Profile", "HungerNet Account");
  const { client, updateUser } = useAuth();
  const toast = useToast();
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

  const apply = (profile: ProfileRecord) => {
    setRecord(profile);
    updateUser({ username: profile.username, displayName: profile.display_name, avatarUrl: profile.avatar_url });
  };

  async function uploadAvatar(file: File, onProgress: (percent: number) => void) {
    const result = await client.request<{ avatar_url: string }>("/users/me/avatar", {
      method: "POST",
      body: file,
      headers: { "Content-Type": file.type },
      onUploadProgress: onProgress,
    });
    setRecord((current) => current && { ...current, avatar_url: result.avatar_url });
    updateUser({ avatarUrl: result.avatar_url });
    toast.success("Profile picture updated");
  }

  if (loadError) return <ErrorState page error={loadError} onRetry={load} title="Couldn't load your profile" />;

  return (
    <>
      <PageHeader
        title="Profile"
        description="How you appear across HungerNet apps and on your public profile."
        actions={
          record && (
            <Button asChild trailingIcon={<ArrowUpRight />}>
              <a href={profileUrl(record.username)}>View public profile</a>
            </Button>
          )
        }
      />
      <SettingsSection title="Picture" description="PNG, JPEG, WebP or GIF up to 5 MB. Cropped to a square.">
        <div className="hn-cluster">
          {record ? (
            <Avatar src={record.avatar_url} name={record.display_name} size={72} />
          ) : (
            <Skeleton width={72} height={72} radius="50%" />
          )}
          <AvatarCropper disabled={!record} onUpload={uploadAvatar} onError={(message) => toast.error(message)} />
        </div>
      </SettingsSection>
      {record ? <IdentityForm record={record} onSaved={apply} /> : <FormSkeleton />}
      {record ? <LinksForm record={record} onSaved={apply} /> : null}
      {record ? <ReadmeForm record={record} onSaved={apply} /> : null}
      {record ? <EmailForm record={record} onSaved={apply} /> : null}
      {record ? <PrivacySection record={record} onSaved={apply} /> : null}
      <StatusSection />
    </>
  );
}

function FormSkeleton() {
  return (
    <SettingsSection title="Public details">
      <Skeleton height={36} />
      <Skeleton height={36} />
      <Skeleton height={96} />
    </SettingsSection>
  );
}

function IdentityForm({ record, onSaved }: { record: ProfileRecord; onSaved: (profile: ProfileRecord) => void }) {
  const { client } = useAuth();
  const toast = useToast();
  const [displayName, setDisplayName] = useState(record.display_name);
  const [username, setUsername] = useState(record.username);
  const [bio, setBio] = useState(record.bio ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const usernameChanged = username !== record.username;
  const usernameError =
    usernameChanged && !/^[a-z0-9_]{1,64}$/.test(username) ? "Use lowercase letters, numbers and underscores only." : "";
  const dirty = displayName !== record.display_name || usernameChanged || bio !== (record.bio ?? "");

  async function save(event: FormEvent) {
    event.preventDefault();
    if (usernameError || !displayName.trim()) return;
    setSaving(true);
    setError("");
    try {
      const updates: Record<string, string | null> = { display_name: displayName.trim(), bio: bio.trim() || null };
      if (usernameChanged) updates.username = username;
      const profile = await client.patch<ProfileRecord>("/users/me", updates);
      onSaved(profile);
      setUsername(profile.username);
      if (usernameChanged && profile.username !== username) {
        toast({ title: "Username adjusted", description: `@${username} was taken, so you are @${profile.username}.` });
      } else {
        toast.success("Profile saved");
      }
    } catch (cause) {
      setError(
        cause instanceof ApiClientError && cause.status === 409
          ? "That username is already in use."
          : (failure(cause, "Couldn't save your profile.") ?? ""),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsSection title="Public details" description="Shown on your profile and next to projects you publish.">
      <form className="hn-stack" onSubmit={save}>
        <Field label="Display name" error={!displayName.trim() ? "Display name can't be empty." : undefined}>
          <Input value={displayName} maxLength={120} onChange={(event) => setDisplayName(event.target.value)} />
        </Field>
        <Field
          label="Username"
          error={usernameError || undefined}
          hint={`hungernet.dev/user/${username || "username"} · if it's taken, a number is added.`}
        >
          <Input
            value={username}
            maxLength={64}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            onChange={(event) => setUsername(event.target.value.toLowerCase())}
          />
        </Field>
        <Field label="Bio" optional hint={`${bio.length}/500`}>
          <Textarea value={bio} maxLength={500} rows={4} onChange={(event) => setBio(event.target.value)} />
        </Field>
        {error && <p className="hn-field-error" role="alert">{error}</p>}
        <div className="hn-cluster" style={{ justifyContent: "flex-end" }}>
          <Button
            variant="ghost"
            disabled={!dirty || saving}
            onClick={() => {
              setDisplayName(record.display_name);
              setUsername(record.username);
              setBio(record.bio ?? "");
              setError("");
            }}
          >
            Reset
          </Button>
          <Button type="submit" variant="primary" loading={saving} disabled={!dirty || Boolean(usernameError)}>
            Save changes
          </Button>
        </div>
      </form>
    </SettingsSection>
  );
}

function EmailForm({ record, onSaved }: { record: ProfileRecord; onSaved: (profile: ProfileRecord) => void }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const toast = useToast();
  const [email, setEmail] = useState(record.email ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const changed = (email.trim().toLowerCase() || null) !== (record.email ?? null);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!changed || !email.trim()) return;
    setSaving(true);
    setError("");
    try {
      const profile = await withSudo(
        () => client.patch<ProfileRecord>("/users/me", { email: email.trim() }),
        "Changing your email address is a sensitive action.",
      );
      onSaved(profile);
      toast.success("Email address updated");
    } catch (cause) {
      const message =
        cause instanceof ApiClientError && cause.status === 409
          ? "That email address is already in use."
          : failure(cause, "Couldn't change your email address.");
      if (message) setError(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsSection title="Email address" description="Used to sign in. Never shown publicly. You'll confirm it's you before it changes.">
      <form className="hn-stack" onSubmit={save}>
        <Field label="Email" error={error || undefined}>
          <Input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
        </Field>
        <div className="hn-cluster" style={{ justifyContent: "flex-end" }}>
          <Button type="submit" loading={saving} disabled={!changed || !email.trim()}>
            Change email
          </Button>
        </div>
      </form>
    </SettingsSection>
  );
}

function formatUntil(value: string | null) {
  if (!value) return "until you turn it off";
  return `until ${new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", weekday: "short" }).format(new Date(value))}`;
}

function StatusSection() {
  const { client, updateUser } = useAuth();
  const toast = useToast();
  const [presence, setPresence] = useState<PresenceState | null>(null);
  const [customStatus, setCustomStatus] = useState("");
  const [invisibleFor, setInvisibleFor] = useState<InvisibleDuration>("60");
  const [busy, setBusy] = useState(false);

  const apply = (next: PresenceState) => {
    setPresence(next);
    setCustomStatus(next.custom_status ?? "");
    updateUser({ presence: next.status, customStatus: next.custom_status });
  };

  useEffect(() => {
    client
      .get<PresenceState>("/users/me/presence")
      .then(apply)
      .catch(() => undefined);
  }, [client]);

  async function save(body: Record<string, unknown>, message?: string) {
    setBusy(true);
    try {
      apply(await client.request<PresenceState>("/users/me/presence", { method: "PUT", body: JSON.stringify(body) }));
      if (message) toast.success(message);
    } catch (cause) {
      toast.error("Couldn't update your status", failure(cause, "Please try again.") ?? undefined);
    } finally {
      setBusy(false);
    }
  }

  const minutes = (value: InvisibleDuration) => (value === "forever" ? null : Number(value));
  const chooseStatus = (status: PresenceStatus) =>
    void save(status === "invisible" ? { status, invisible_minutes: minutes(invisibleFor) } : { status });

  return (
    <SettingsSection
      title="Status"
      description="How you appear to others while you're signed in. Idle is also set automatically when you step away."
    >
      {presence ? (
        <>
          <RadioCards
            aria-label="Presence status"
            columns={2}
            value={presence.status}
            onValueChange={chooseStatus}
            options={PRESENCE_OPTIONS.map((option) => ({
              value: option.value,
              label: option.label,
              description: option.description || undefined,
              icon: <PresenceIndicator status={option.value} size={14} />,
            }))}
          />
          <p className="hn-hint">
            {presence.status === "invisible"
              ? `You're invisible ${formatUntil(presence.invisible_until)}.`
              : `Others see you as ${presence.effective === "dnd" ? "Do Not Disturb" : presence.effective}.`}
          </p>
          <Field label="Invisible for" hint="Your normal status returns automatically when the time is up.">
            <Select
              value={invisibleFor}
              disabled={busy}
              options={INVISIBLE_DURATIONS}
              onValueChange={(next) => {
                setInvisibleFor(next);
                if (presence.status === "invisible") void save({ status: "invisible", invisible_minutes: minutes(next) });
              }}
            />
          </Field>
          <Card as="div" style={{ "--card-padding": "var(--space-4)" } as CSSProperties}>
            <form
              className="hn-stack"
              style={{ gap: "var(--space-3)" }}
              onSubmit={(event) => {
                event.preventDefault();
                void save({ custom_status: customStatus }, "Custom status saved");
              }}
            >
              <Field label="Custom status" optional hint={`${[...customStatus].length}/${CUSTOM_STATUS_MAX}`}>
                <Input
                  value={customStatus}
                  placeholder="Working on something new"
                  disabled={busy}
                  onChange={(event) => setCustomStatus([...event.target.value].slice(0, CUSTOM_STATUS_MAX).join(""))}
                />
              </Field>
              <div className="hn-cluster" style={{ justifyContent: "flex-end" }}>
                {presence.custom_status && (
                  <Button variant="ghost" disabled={busy} onClick={() => void save({ custom_status: null }, "Custom status cleared")}>
                    Clear
                  </Button>
                )}
                <Button type="submit" disabled={busy || customStatus === (presence.custom_status ?? "")}>
                  Save status
                </Button>
              </div>
            </form>
          </Card>
        </>
      ) : (
        <Skeleton height={120} />
      )}
    </SettingsSection>
  );
}
