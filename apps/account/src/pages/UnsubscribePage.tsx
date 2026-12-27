import { useAuth, useLoader } from "@hungernet/auth";
import { Button, Callout, LoadingState, usePageTitle } from "@hungernet/ui";
import { useState } from "react";
import { AuthCard } from "../components/AuthLayout";
import { failure } from "../lib";
import { useLinkToken } from "../linkToken";

interface Subscription {
  category: string;
  email: string;
  subscribed: boolean;
}

const LABELS: Record<string, string> = {
  sign_in: "new sign-in alerts",
  activity: "project and team activity",
  releases: "new releases of projects you watch",
  followed_projects: "new projects of people you follow",
  followers: "new followers",
  listing: "directory decisions about your projects",
  offers: "project offers",
  teams: "team invitations",
  badges: "badges you get",
  minecraft: "your Minecraft players",
  hungerapi: "your HungerAPI requests and tokens",
};

/** `/unsubscribe#token=…`: stop one kind of optional email, without signing in. */
export function UnsubscribePage() {
  usePageTitle("Email preferences", "HungerNet Account");
  const { client } = useAuth();
  const token = useLinkToken();
  const query = `token=${encodeURIComponent(token)}`;
  const link = useLoader(
    ["unsubscribe", token],
    (signal) => client.get<Subscription>(`/email/unsubscribe/status?${query}`, { signal }),
    { enabled: Boolean(token), staleTime: Infinity },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function change(subscribed: boolean) {
    setBusy(true);
    setError("");
    try {
      link.setData(await client.post<Subscription>(`/email/unsubscribe?${query}&resubscribe=${subscribed}`, {}));
    } catch (cause) {
      setError(failure(cause, "That didn't go through. Try again.") ?? "");
    } finally {
      setBusy(false);
    }
  }

  if (!token || link.error) {
    return (
      <AuthCard
        title="This link doesn't work"
        description="Open it from the email again, or sign in to choose which emails you get."
      >
        <Button asChild variant="primary" size="lg" block>
          <a href="/notifications">Email settings</a>
        </Button>
      </AuthCard>
    );
  }
  if (!link.data) return <LoadingState page label="Checking your link…" />;

  const { category, email, subscribed } = link.data;
  const label = LABELS[category] ?? "these emails";
  return (
    <AuthCard
      title={subscribed ? "Stop these emails?" : "You're unsubscribed"}
      description={
        subscribed
          ? `${email} gets emails about ${label}.`
          : `${email} won't get emails about ${label} anymore. Security emails, like password resets, still arrive.`
      }
    >
      {error && <Callout tone="danger">{error}</Callout>}
      <Button
        variant={subscribed ? "primary" : "secondary"}
        size="lg"
        block
        loading={busy}
        onClick={() => void change(!subscribed)}
      >
        {subscribed ? "Unsubscribe" : "Turn them back on"}
      </Button>
      <Button asChild variant="ghost" block>
        <a href="/notifications">All email settings</a>
      </Button>
    </AuthCard>
  );
}
