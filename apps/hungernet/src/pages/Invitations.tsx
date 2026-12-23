import { useApiQuery, useAuth } from "@hungernet/auth";
import type { Invitation, PendingInvitation } from "@hungernet/types";
import { Avatar, Badge, Button, Card, ProjectIcon, useToast } from "@hungernet/ui";
import { Check, X } from "lucide-react";
import { useState } from "react";
import { formatDate } from "../lib";

function errorText(cause: unknown) {
  return cause instanceof Error && cause.message ? cause.message : "Please try again.";
}

/**
 * Your teams and Your projects: what you're invited to, to accept or decline. You're in
 * nobody's team or project before that.
 */
export function Invitations({ to, onAccepted }: { to: "team" | "project"; onAccepted: () => void }) {
  const { client, user } = useAuth();
  const toast = useToast();
  const query = useApiQuery<Invitation[]>(user ? "/invitations" : null);
  const invitations = (query.data ?? []).filter((invitation) => invitation[to]);
  const [busy, setBusy] = useState<string | null>(null);
  if (invitations.length === 0) return null;

  const answer = async (invitation: Invitation, choice: "accept" | "decline") => {
    const name = invitation.team?.name ?? invitation.project?.title;
    setBusy(invitation.id);
    try {
      await client.post(`/invitations/${invitation.id}/${choice}`, {});
      query.setData((current) => current?.filter((item) => item.id !== invitation.id));
      if (choice === "accept") {
        onAccepted();
        toast.success(to === "team" ? `You joined ${name}` : `You can now edit ${name}`);
      } else {
        toast.success("Invitation declined");
      }
    } catch (cause) {
      toast.error(`Couldn't ${choice} the invitation`, errorText(cause));
      void query.reload();
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card
      className="hub-transfer-inbox"
      title="Invitations"
      description={to === "team" ? "You only join the ones you accept." : "Accept to help maintain a project. You'll be listed on its page."}
      flush
    >
      <ul className="hub-member-list">
        {invitations.map((invitation) => (
          <li key={invitation.id} className="hub-transfer-offer">
            {invitation.project ? <ProjectIcon project={invitation.project} size={36} /> : <Avatar name={invitation.team?.name ?? ""} size={36} square />}
            <div className="hn-table-person-text" style={{ flex: 1, minWidth: 0 }}>
              <span>{invitation.team?.name ?? invitation.project?.title}</span>
              <span>
                {invitation.invited_by && `From @${invitation.invited_by.username} · `}
                {invitation.role === "admin" && "as an admin · "}open until {formatDate(invitation.expires_at)}
              </span>
            </div>
            <div className="hn-cluster">
              <Button variant="ghost" leadingIcon={<X />} disabled={busy === invitation.id} onClick={() => void answer(invitation, "decline")}>
                Decline
              </Button>
              <Button variant="primary" leadingIcon={<Check />} loading={busy === invitation.id} onClick={() => void answer(invitation, "accept")}>
                Accept
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** In a list of members: the people who haven't answered yet. */
export function PendingInvitations({
  people = [],
  canWithdraw = () => true,
  onWithdraw,
}: {
  people?: PendingInvitation[];
  canWithdraw?: (person: PendingInvitation) => boolean;
  onWithdraw: (username: string) => void;
}) {
  return people.map((person) => (
    <li key={person.username}>
      <Avatar src={person.avatar_url} name={person.display_name} size={36} />
      <div className="hn-table-person-text" style={{ flex: 1, minWidth: 0 }}>
        <span>{person.display_name}</span>
        <span>
          @{person.username} · {person.role === "admin" && "as an admin · "}open until {formatDate(person.expires_at)}
        </span>
      </div>
      <Badge>Invited</Badge>
      {canWithdraw(person) && (
        <Button variant="ghost" size="sm" aria-label={`Withdraw the invitation of @${person.username}`} onClick={() => onWithdraw(person.username)}>
          Withdraw
        </Button>
      )}
    </li>
  ));
}
