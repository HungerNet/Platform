import { useAuth, useSudo } from "@hungernet/auth";
import { hubUrl } from "@hungernet/api-client";
import { Button, Callout, Dialog, DialogClose, Field, Input, SettingsSection, Skeleton } from "@hungernet/ui";
import { Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { failure } from "../lib";

interface PlanTeam {
  slug: string;
  name: string;
  members: number;
}

interface DeletionPlan {
  projects: { id: string; slug: string; title: string }[];
  teams: PlanTeam[];
  blocking_teams: PlanTeam[];
  last_superuser: boolean;
  blocked: boolean;
}

/**
 * Deleting your own account (`POST /users/me/delete`). Lists what goes with it first, so
 * projects can be offered to someone else, and explains anything that blocks it.
 */
export function DeleteAccountSection({ username }: { username: string }) {
  const { client, signOut } = useAuth();
  const { withSudo } = useSudo();
  const [plan, setPlan] = useState<DeletionPlan | null>(null);
  const [loadError, setLoadError] = useState("");
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    client
      .get<DeletionPlan>("/users/me/deletion")
      .then(setPlan)
      .catch((cause: unknown) => setLoadError(failure(cause, "Couldn't check what would be deleted.") ?? ""));
  }, [client]);

  // Links like /security#delete arrive before this section exists, so scroll once it has loaded.
  useEffect(() => {
    if (plan && window.location.hash === "#delete") document.getElementById("delete")?.scrollIntoView();
  }, [plan]);

  const matches = typed.trim().replace(/^@/, "").toLowerCase() === username.toLowerCase();

  async function remove() {
    if (!matches) return;
    setBusy(true);
    setError("");
    try {
      await withSudo(() => client.post("/users/me/delete", { username }), "Deleting your account can't be undone.");
      await signOut();
      window.location.assign(hubUrl("/"));
    } catch (cause) {
      setError(failure(cause, "Your account couldn't be deleted.") ?? "");
      setBusy(false);
    }
  }

  return (
    <SettingsSection
      id="delete"
      title="Delete account"
      description="Deletes your account for good: your profile, sign-in methods and sessions, follows, stars and memberships. This can't be undone."
    >
      {loadError ? (
        <Callout tone="danger">{loadError}</Callout>
      ) : !plan ? (
        <Skeleton height="2.5rem" />
      ) : (
        <div className="hn-stack">
          {plan.projects.length > 0 && (
            <Callout tone="warning" title="Projects you own are deleted too">
              <ul className="account-delete-list">
                {plan.projects.map((project) => (
                  <li key={project.id}>
                    <a href={hubUrl(`/p/${encodeURIComponent(project.slug)}/edit`)}>{project.title}</a>
                  </li>
                ))}
              </ul>
              To keep one going, offer it to someone first: open it, go to People and use Transfer ownership.
            </Callout>
          )}
          {plan.teams.length > 0 && (
            <p className="hn-muted" style={{ fontSize: "var(--text-sm)" }}>
              Teams with no one else in them are deleted too: {plan.teams.map((team) => team.name).join(", ")}.
            </p>
          )}
          {plan.blocking_teams.length > 0 && (
            <Callout tone="danger" title="Hand on your teams first">
              These teams have other members, so make one of them the owner before you delete your account:
              <ul className="account-delete-list">
                {plan.blocking_teams.map((team) => (
                  <li key={team.slug}>
                    <a href={hubUrl(`/team/${encodeURIComponent(team.slug)}/settings`)}>{team.name}</a>
                  </li>
                ))}
              </ul>
            </Callout>
          )}
          {plan.last_superuser && (
            <Callout tone="danger" title="You're the last superuser">
              Make someone else a superuser before you delete your account, or nobody will be able to run HungerNet.
            </Callout>
          )}
          <div className="hn-cluster" style={{ justifyContent: "flex-end" }}>
            <Button variant="danger" leadingIcon={<Trash2 />} disabled={plan.blocked} onClick={() => setOpen(true)}>
              Delete account…
            </Button>
          </div>
        </div>
      )}

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            setTyped("");
            setError("");
          }
        }}
        title="Delete your account?"
        description={
          plan && plan.projects.length > 0
            ? `Your account and ${plan.projects.length === 1 ? "1 project" : `${plan.projects.length} projects`} will be deleted for good.`
            : "Your account will be deleted for good."
        }
        tone="danger"
        icon={<Trash2 />}
        dismissible={!busy}
        onSubmit={() => void remove()}
        footer={
          <>
            <DialogClose asChild>
              <Button disabled={busy}>Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="danger" loading={busy} disabled={!matches}>
              Delete account
            </Button>
          </>
        }
      >
        <Field label={`Type ${username} to confirm`} error={error || undefined}>
          <Input autoComplete="off" spellCheck={false} value={typed} onChange={(event) => setTyped(event.target.value)} />
        </Field>
      </Dialog>
    </SettingsSection>
  );
}
