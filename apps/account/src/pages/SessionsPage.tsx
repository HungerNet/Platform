import { useAuth } from "@hungernet/auth";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
  usePageTitle,
  useConfirm,
  useToast,
} from "@hungernet/ui";
import { LogOut, Monitor, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { formatDateTime, relativeTime } from "../lib";

interface SessionRecord {
  id: string;
  device_label: string | null;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  current: boolean;
}

function isMobile(label: string | null) {
  return Boolean(label && /iphone|ipad|android|mobile/i.test(label));
}

export function SessionsPage() {
  usePageTitle("Sessions & devices", "HungerNet Account");
  const { client } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const [sessions, setSessions] = useState<SessionRecord[] | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);

  const load = async () => {
    try {
      setSessions(await client.get<SessionRecord[]>("/users/me/sessions"));
      setLoadError(null);
    } catch (cause) {
      setLoadError(cause);
    }
  };

  useEffect(() => {
    void load();
  }, [client]);

  const others = sessions?.filter((session) => !session.current) ?? [];

  const revoke = async (session: SessionRecord) => {
    const ok = await confirm({
      title: "Sign out this device?",
      description: `${session.device_label || "This device"} will need to sign in again.`,
      confirmLabel: "Sign out device",
      tone: "danger",
      onConfirm: () => client.delete(`/users/me/sessions/${session.id}`),
    });
    if (ok) {
      toast.success("Device signed out");
      await load();
    }
  };

  const revokeOthers = async () => {
    const ok = await confirm({
      title: "Sign out all other sessions?",
      description: `${others.length} other ${others.length === 1 ? "session" : "sessions"} will be signed out. This device stays signed in.`,
      confirmLabel: "Sign out others",
      tone: "danger",
      onConfirm: () => client.delete("/users/me/sessions"),
    });
    if (ok) {
      toast.success("Other sessions signed out");
      await load();
    }
  };

  return (
    <>
      <PageHeader
        title="Sessions & devices"
        description="Browsers and devices signed in to your HungerNet account."
        actions={
          others.length > 0 && (
            <Button variant="danger-soft" leadingIcon={<LogOut />} onClick={() => void revokeOthers()}>
              Sign out other sessions
            </Button>
          )
        }
      />
      {loadError ? (
        <ErrorState bordered error={loadError} onRetry={() => void load()} />
      ) : !sessions ? (
        <Card flush>
          {[0, 1, 2].map((index) => (
            <div key={index} className="account-row account-row--padded">
              <Skeleton width={36} height={36} radius={8} />
              <div className="account-row-text" style={{ gap: 6 }}>
                <Skeleton width="40%" />
                <Skeleton width="65%" />
              </div>
            </div>
          ))}
        </Card>
      ) : sessions.length === 0 ? (
        <EmptyState bordered title="No active sessions" />
      ) : (
        <Card flush>
          <ul className="account-list account-list--divided">
            {sessions.map((session) => (
              <li key={session.id} className="account-row account-row--padded">
                <span className="account-row-icon">{isMobile(session.device_label) ? <Smartphone /> : <Monitor />}</span>
                <div className="account-row-text">
                  <strong>
                    {session.device_label || "Unknown device"}{" "}
                    {session.current && (
                      <Badge tone="success" dot>
                        This device
                      </Badge>
                    )}
                  </strong>
                  <span title={formatDateTime(session.last_seen_at)}>
                    Active {relativeTime(session.last_seen_at)} · signed in {formatDateTime(session.created_at)}
                  </span>
                </div>
                {!session.current && (
                  <Button variant="ghost" onClick={() => void revoke(session)}>
                    Sign out
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
