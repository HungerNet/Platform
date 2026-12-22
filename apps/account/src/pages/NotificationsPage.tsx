import { useApiQuery, useAuth } from "@hungernet/auth";
import {
  Button,
  Callout,
  ErrorState,
  PageHeader,
  SettingsSection,
  Skeleton,
  ToggleRow,
  usePageTitle,
  useToast,
} from "@hungernet/ui";
import { useState } from "react";
import { Link } from "react-router-dom";
import { failure } from "../lib";

interface EmailPreferences {
  sign_in: boolean;
  activity: boolean;
  releases: boolean;
  /** The platform can send email at all. */
  available: boolean;
  /** Only confirmed addresses get optional email. */
  verified: boolean;
}

export function NotificationsPage() {
  usePageTitle("Email notifications", "HungerNet Account");
  const { client } = useAuth();
  const toast = useToast();
  const { data, error, reload, setData } = useApiQuery<EmailPreferences>("/users/me/email-preferences");
  const [busy, setBusy] = useState(false);

  async function save(change: Partial<EmailPreferences>) {
    if (!data) return;
    setBusy(true);
    setData({ ...data, ...change });
    try {
      setData(await client.put<EmailPreferences>("/users/me/email-preferences", change));
    } catch (cause) {
      setData(data);
      toast.error("Couldn't save that", failure(cause, "Please try again.") ?? undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Email notifications" description="Which emails HungerNet sends you." />
      {error ? (
        <ErrorState bordered error={error} onRetry={() => void reload()} />
      ) : (
        <SettingsSection
          title="Optional emails"
          description="Password resets and warnings about changes to your account are always sent."
        >
          {!data ? (
            <>
              <Skeleton height={40} />
              <Skeleton height={40} />
            </>
          ) : (
            <>
              {!data.available ? (
                <Callout tone="neutral" title="HungerNet isn't sending email right now">
                  Your choices are kept for when it does.
                </Callout>
              ) : (
                !data.verified && (
                  <Callout
                    tone="warning"
                    title="Confirm your email address first"
                    action={
                      <Button asChild size="sm">
                        <Link to="/profile#email">Email address</Link>
                      </Button>
                    }
                  >
                    These only go to confirmed addresses.
                  </Callout>
                )
              )}
              <ToggleRow
                control="switch"
                label="New sign-ins"
                description="When your account is signed in to on a device or browser we haven't seen."
                checked={data.sign_in}
                disabled={busy}
                onCheckedChange={(sign_in) => void save({ sign_in })}
              />
              <ToggleRow
                control="switch"
                label="Projects and teams"
                description="Offers to take over a project, answers to yours, and being added to a team."
                checked={data.activity}
                disabled={busy}
                onCheckedChange={(activity) => void save({ activity })}
              />
              <ToggleRow
                control="switch"
                label="New releases"
                description="When a project you watch publishes a new version. The bell on hungernet.dev shows them either way."
                checked={data.releases}
                disabled={busy}
                onCheckedChange={(releases) => void save({ releases })}
              />
            </>
          )}
        </SettingsSection>
      )}
    </>
  );
}
