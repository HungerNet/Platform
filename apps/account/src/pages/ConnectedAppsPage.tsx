import { useAuth } from "@hungernet/auth";
import type { AppGrant } from "@hungernet/types";
import {
  Button,
  Callout,
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
  usePageTitle,
  useConfirm,
  useToast,
} from "@hungernet/ui";
import { AppWindow, ArrowUpRight } from "lucide-react";
import { useEffect, useState } from "react";
import { formatDate, relativeTime } from "../lib";

export function ConnectedAppsPage() {
  usePageTitle("Connected apps", "HungerNet Account");
  const { client } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const [grants, setGrants] = useState<AppGrant[] | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);

  const load = async () => {
    try {
      setGrants(await client.get<AppGrant[]>("/auth/grants"));
      setLoadError(null);
    } catch (cause) {
      setLoadError(cause);
    }
  };

  useEffect(() => {
    void load();
  }, [client]);

  const disconnect = async (grant: AppGrant) => {
    const ok = await confirm({
      title: `Disconnect ${grant.name}?`,
      description: `${grant.name} will be signed out on every device. You can sign in to it again at any time.`,
      confirmLabel: "Disconnect",
      tone: "danger",
      onConfirm: () => client.delete(`/auth/grants/${encodeURIComponent(grant.client_id)}`),
    });
    if (ok) {
      toast.success(`${grant.name} disconnected`);
      await load();
    }
  };

  return (
    <>
      <PageHeader
        title="Connected apps"
        description="HungerNet apps you've signed in to with this account. They can see your public profile: username, display name and picture."
      />
      <Callout tone="info" title="All of these are HungerNet apps">
        HungerNet doesn't let third-party apps use your account. Disconnecting an app signs it out everywhere.
      </Callout>
      <div style={{ height: "var(--space-5)" }} />
      {loadError ? (
        <ErrorState bordered error={loadError} onRetry={() => void load()} />
      ) : !grants ? (
        <Card flush>
          {[0, 1].map((index) => (
            <div key={index} className="account-row account-row--padded">
              <Skeleton width={36} height={36} radius={8} />
              <div className="account-row-text" style={{ gap: 6 }}>
                <Skeleton width="30%" />
                <Skeleton width="55%" />
              </div>
            </div>
          ))}
        </Card>
      ) : grants.length === 0 ? (
        <EmptyState
          bordered
          icon={<AppWindow />}
          title="No connected apps"
          description="When you sign in to a HungerNet app like hungernet.dev or Hunger SMP, it shows up here."
        />
      ) : (
        <Card flush>
          <ul className="account-list account-list--divided">
            {grants.map((grant) => (
              <li key={grant.client_id} className="account-row account-row--padded">
                <span className="account-row-icon account-row-icon--letter" aria-hidden="true">
                  {grant.name.slice(0, 1)}
                </span>
                <div className="account-row-text">
                  <strong>
                    {grant.origin ? (
                      <a className="account-row-link" href={grant.origin}>
                        {grant.name}
                        <ArrowUpRight size={14} />
                      </a>
                    ) : (
                      grant.name
                    )}
                  </strong>
                  <span>
                    Connected {formatDate(grant.created_at)} · last used {relativeTime(grant.last_used_at)}
                    {grant.active_sessions > 0 &&
                      ` · ${grant.active_sessions} active ${grant.active_sessions === 1 ? "session" : "sessions"}`}
                  </span>
                </div>
                <Button variant="ghost" onClick={() => void disconnect(grant)}>
                  Disconnect
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
