import { projectUrl, RELEASE_EMAIL_LABELS, RELEASE_VERSION_LABELS } from "@hungernet/api-client";
import { useApiQuery, useAuth } from "@hungernet/auth";
import type { NotificationPreferences, ReleaseEmails, ReleaseVersions, WatchChoices, WatchedProject } from "@hungernet/types";
import {
  Button,
  Callout,
  ErrorState,
  Field,
  IconButton,
  PageHeader,
  ProjectIcon,
  Select,
  SettingsSection,
  Skeleton,
  Switch,
  ToggleRow,
  usePageTitle,
  useToast,
} from "@hungernet/ui";
import { BellOff } from "lucide-react";
import { Fragment, useState } from "react";
import { Link } from "react-router-dom";
import { failure } from "../lib";

const PREFERENCES = "/users/me/notification-preferences";
const WATCHED = "/users/me/watched-projects";

const EMAILS: ReadonlyArray<ReleaseEmails | "off"> = ["instant", "daily", "weekly", "off"];
const VERSIONS: readonly ReleaseVersions[] = ["all", "stable"];

/** Everything but releases, which have a section of their own. */
const TOPICS = [
  { key: "followed_projects", label: "New projects", description: "Someone you follow published a project." },
  { key: "followers", label: "New followers", description: "Someone follows your profile." },
  { key: "listing", label: "Directory decisions", description: "A moderator approved or declined a place in the directory for your project." },
  { key: "offers", label: "Project offers", description: "Someone offers you a project or invites you to maintain one, or answers you." },
  { key: "teams", label: "Teams", description: "Someone invites you to a team, or answers your invitation." },
  { key: "badges", label: "Badges", description: "You got a badge." },
  { key: "minecraft", label: "Minecraft", description: "A player you linked reached a milestone, or won the week or month." },
  { key: "hungerapi", label: "HungerAPI", description: "Your request for a token is answered, or a token ends. Reviewers also hear about new requests." },
  { key: "sign_in", label: "New sign-ins", description: "Your account was signed in to on a device or browser we haven't seen." },
] as const;

type Changes = Partial<Pick<NotificationPreferences, "email" | "site" | "release_emails" | "release_versions">>;

function apply(preferences: NotificationPreferences, changes: Changes): NotificationPreferences {
  return {
    ...preferences,
    ...changes,
    email: { ...preferences.email, ...changes.email },
    site: { ...preferences.site, ...changes.site },
  };
}

export function NotificationsPage() {
  usePageTitle("Notifications", "HungerNet Account");
  const { client } = useAuth();
  const toast = useToast();
  const { data, error, reload, setData } = useApiQuery<NotificationPreferences>(PREFERENCES);
  const [busy, setBusy] = useState(false);

  async function save(changes: Changes) {
    if (!data) return;
    setBusy(true);
    setData(apply(data, changes));
    try {
      setData(await client.put<NotificationPreferences>(PREFERENCES, changes));
    } catch (cause) {
      setData(data);
      toast.error("Couldn't save that", failure(cause, "Please try again.") ?? undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Notifications" description="What HungerNet tells you about, by email and under the bell." />
      {error ? (
        <ErrorState bordered error={error} onRetry={() => void reload()} />
      ) : !data ? (
        <div className="hn-stack">
          <Skeleton height={40} />
          <Skeleton height={40} />
          <Skeleton height={40} />
        </div>
      ) : (
        <>
          <EmailProblem preferences={data} />
          <SettingsSection id="releases" title="New versions" description="When a project you watch publishes a release.">
            <div className="hn-grid" style={{ ["--grid-min" as string]: "12rem" } as React.CSSProperties}>
              <Field label="Emails">
                <Select<ReleaseEmails | "off">
                  value={data.email.releases ? data.release_emails : "off"}
                  disabled={busy}
                  onValueChange={(next) =>
                    void save(next === "off" ? { email: { releases: false } } : { email: { releases: true }, release_emails: next })
                  }
                  options={EMAILS.map((value) => ({ value, label: RELEASE_EMAIL_LABELS[value] }))}
                />
              </Field>
              <Field label="Versions">
                <Select<ReleaseVersions>
                  value={data.release_versions}
                  disabled={busy}
                  onValueChange={(release_versions) => void save({ release_versions })}
                  options={VERSIONS.map((value) => ({ value, label: RELEASE_VERSION_LABELS[value] }))}
                />
              </Field>
            </div>
            <p className="hn-hint">
              Stable leaves out betas and alphas. Summaries come at 08:00 UTC, the weekly one on Mondays, and only when there&apos;s something new.
            </p>
            <ToggleRow
              control="switch"
              label="Show them under the bell"
              description="Right away, whatever you chose for emails."
              checked={data.site.releases}
              disabled={busy}
              onCheckedChange={(releases) => void save({ site: { releases } })}
            />
          </SettingsSection>
          <WatchedProjects preferences={data} />
          <SettingsSection
            id="other"
            title="Everything else"
            description="Password resets, warnings about changes to your account and messages from moderators are always sent."
          >
            <div className="acc-topics" role="group" aria-label="Everything else">
              <span aria-hidden="true" />
              <span aria-hidden="true">Email</span>
              <span aria-hidden="true">Bell</span>
              {TOPICS.map(({ key, label, description }) => (
                <Fragment key={key}>
                  <div className="hn-check-row-text">
                    <span>{label}</span>
                    <span>{description}</span>
                  </div>
                  <Switch aria-label={`${label}: email`} checked={data.email[key]} disabled={busy} onCheckedChange={(on) => void save({ email: { [key]: on } })} />
                  {key in data.site ? (
                    <Switch aria-label={`${label}: bell`} checked={data.site[key]} disabled={busy} onCheckedChange={(on) => void save({ site: { [key]: on } })} />
                  ) : (
                    <span className="hn-subtle" aria-hidden="true">
                      —
                    </span>
                  )}
                </Fragment>
              ))}
            </div>
          </SettingsSection>
        </>
      )}
    </>
  );
}

function EmailProblem({ preferences }: { preferences: NotificationPreferences }) {
  if (!preferences.available) {
    return (
      <Callout tone="neutral" title="HungerNet isn't sending email right now">
        Your choices are kept for when it does.
      </Callout>
    );
  }
  if (preferences.verified) return null;
  return (
    <Callout
      tone="warning"
      title="Confirm your email address first"
      action={
        <Button asChild size="sm">
          <Link to="/profile#email">Email address</Link>
        </Button>
      }
    >
      Notifications only go to confirmed addresses.
    </Callout>
  );
}

/** Each watched project, which can differ from the choices above. */
function WatchedProjects({ preferences }: { preferences: NotificationPreferences }) {
  const { client } = useAuth();
  const toast = useToast();
  const { data, error, reload, setData } = useApiQuery<WatchedProject[]>(WATCHED);
  const [busy, setBusy] = useState("");
  const emailsOff = !preferences.email.releases;

  async function change(item: WatchedProject, work: () => Promise<unknown>, next: WatchedProject[]) {
    const before = data ?? [];
    setBusy(item.project.id);
    setData(next);
    try {
      await work();
    } catch (cause) {
      setData(before);
      toast.error("Couldn't save that", failure(cause, "Please try again.") ?? undefined);
    } finally {
      setBusy("");
    }
  }

  const choose = (item: WatchedProject, choices: Partial<WatchChoices>) => {
    const body: WatchChoices = { email: item.email, versions: item.versions, ...choices };
    void change(
      item,
      () => client.put(`/projects/${item.project.id}/watch`, body),
      (data ?? []).map((other) => (other === item ? { ...item, ...body } : other)),
    );
  };
  const stop = (item: WatchedProject) =>
    void change(
      item,
      () => client.delete(`/projects/${item.project.id}/watch`),
      (data ?? []).filter((other) => other !== item),
    );

  return (
    <SettingsSection id="watched" title="Projects you watch" description="Each can have its own settings. The others follow what you chose above.">
      {error ? (
        <ErrorState bordered error={error} onRetry={() => void reload()} />
      ) : !data ? (
        <Skeleton height={48} />
      ) : data.length === 0 ? (
        <p className="hn-muted" style={{ margin: 0 }}>
          None yet. Press Watch on a project&apos;s page to hear about its releases.
        </p>
      ) : (
        <ul className="acc-watched" aria-label="Projects you watch">
          {data.map((item) => (
            <li key={item.project.id}>
              <div className="acc-watched-head">
                <a href={projectUrl(item.project.slug)} className="acc-watched-name">
                  <ProjectIcon project={item.project} size={32} />
                  <span>{item.project.title}</span>
                </a>
                <IconButton size="sm" label={`Stop watching ${item.project.title}`} icon={<BellOff />} disabled={busy === item.project.id} onClick={() => stop(item)} />
              </div>
              <div className="hn-grid" style={{ ["--grid-min" as string]: "11rem", gap: "var(--space-3)" } as React.CSSProperties}>
              <Select<ReleaseEmails | "off" | "default">
                aria-label={`Emails about ${item.project.title}`}
                value={emailsOff ? "off" : (item.email ?? "default")}
                disabled={emailsOff || busy === item.project.id}
                onValueChange={(email) => choose(item, { email: email === "default" ? null : email })}
                options={[{ value: "default", label: "Emails as above" }, ...EMAILS.map((value) => ({ value, label: RELEASE_EMAIL_LABELS[value] }))]}
              />
              <Select<ReleaseVersions | "default">
                aria-label={`Versions of ${item.project.title}`}
                value={item.versions ?? "default"}
                disabled={busy === item.project.id}
                onValueChange={(versions) => choose(item, { versions: versions === "default" ? null : versions })}
                options={[{ value: "default", label: "Versions as above" }, ...VERSIONS.map((value) => ({ value, label: RELEASE_VERSION_LABELS[value] }))]}
              />
              </div>
            </li>
          ))}
        </ul>
      )}
    </SettingsSection>
  );
}
