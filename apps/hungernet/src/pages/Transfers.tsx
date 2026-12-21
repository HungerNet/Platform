import { SudoCancelledError, useAuth, useSudo } from "@hungernet/auth";
import type { ProjectDetail, ProjectTransfer, ProjectTransferInbox } from "@hungernet/types";
import { Avatar, Button, Card, Field, Input, ProjectIcon, Textarea, useConfirm, useToast } from "@hungernet/ui";
import { ArrowRightLeft, Check, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { formatDate } from "../lib";

function errorText(cause: unknown, fallback: string) {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

/**
 * Project editor, People tab: the owner offers the project to someone, who accepts or
 * declines it. Nothing changes until they accept; the owner then stays on as a maintainer.
 */
export function TransferCard({ project, onChange }: { project: ProjectDetail; onChange: (p: ProjectDetail) => void }) {
  const { client, user } = useAuth();
  const { withSudo } = useSudo();
  const confirm = useConfirm();
  const toast = useToast();
  const [username, setUsername] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const isOwner = (project.owners ?? []).some((person) => person.role === "owner" && person.username === user?.username);
  const offer = project.pending_transfer;
  if (!isOwner) return null;

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const name = username.trim().replace(/^@/, "");
    if (!name) return;
    await confirm({
      title: `Offer ${project.title} to @${name}?`,
      description:
        "If they accept, they become the owner and you stay on as a maintainer. Only the owner can manage people, transfer or delete the project." +
        (project.listing === "official" ? "" : " Its address moves to their profile."),
      confirmLabel: "Send offer",
      onConfirm: async () => {
        try {
          onChange(
            await withSudo(
              () => client.post<ProjectDetail>(`/projects/${project.id}/transfer`, { username: name, message: note.trim() || null }),
              "Offering a project to someone is a sensitive action.",
            ),
          );
          toast.success(`Offer sent to @${name}`, "They'll find it under Your projects.");
          setUsername("");
          setNote("");
        } catch (cause) {
          if (!(cause instanceof SudoCancelledError)) toast.error("Couldn't send the offer", errorText(cause, "Please try again."));
        }
      },
    });
  };

  const withdraw = async () => {
    setBusy(true);
    try {
      onChange(await client.delete<ProjectDetail>(`/projects/${project.id}/transfer`));
      toast.success("Offer withdrawn");
    } catch (cause) {
      toast.error("Couldn't withdraw the offer", errorText(cause, "Please try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title="Transfer ownership"
      description="Offer this project to someone else. It's up to them: nothing changes unless they accept."
    >
      {offer ? (
        <div className="hub-transfer-pending">
          <Avatar src={offer.to_user.avatar_url} name={offer.to_user.display_name} size={36} />
          <div className="hn-table-person-text" style={{ flex: 1 }}>
            <span>Waiting for @{offer.to_user.username}</span>
            <span>Offer open until {formatDate(offer.expires_at)}</span>
          </div>
          <Button variant="ghost" loading={busy} onClick={() => void withdraw()}>
            Withdraw
          </Button>
        </div>
      ) : (
        <form className="hn-stack" style={{ gap: "var(--space-3)" }} onSubmit={(event) => void send(event)}>
          <Field label="New owner">
            <Input placeholder="username" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} />
          </Field>
          <Field label="Message" optional hint="Shown with the offer.">
            <Textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div>
            <Button type="submit" leadingIcon={<ArrowRightLeft />} disabled={!username.trim()}>
              Offer ownership
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

/** Your projects: ownership offers made to you, to accept or decline. */
export function OwnershipOffers({ onAccepted }: { onAccepted: () => void }) {
  const { client, status } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const navigate = useNavigate();
  const [offers, setOffers] = useState<ProjectTransfer[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (status !== "authenticated") return;
    client
      .get<ProjectTransferInbox>("/project-transfers")
      .then((inbox) => setOffers(inbox.incoming))
      .catch(() => undefined);
  }, [client, status]);

  if (offers.length === 0) return null;
  const drop = (offer: ProjectTransfer) => setOffers((current) => current.filter((item) => item.id !== offer.id));

  const accept = async (offer: ProjectTransfer) => {
    await confirm({
      title: `Become the owner of ${offer.project.title}?`,
      description: `@${offer.from_user.username} stays on as a maintainer. You'll be able to manage people, transfer or delete it.`,
      confirmLabel: "Accept",
      onConfirm: async () => {
        setBusy(offer.id);
        try {
          const project = await client.post<ProjectDetail>(`/project-transfers/${offer.id}/accept`, {});
          drop(offer);
          onAccepted();
          toast.success(`You now own ${project.title}`);
          navigate(`/p/${project.slug}/edit`);
        } catch (cause) {
          drop(offer);
          toast.error("Couldn't accept the offer", errorText(cause, "Please try again."));
        } finally {
          setBusy(null);
        }
      },
    });
  };

  const decline = async (offer: ProjectTransfer) => {
    setBusy(offer.id);
    try {
      await client.post(`/project-transfers/${offer.id}/decline`, {});
      drop(offer);
      toast.success("Offer declined");
    } catch (cause) {
      toast.error("Couldn't decline the offer", errorText(cause, "Please try again."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="hub-transfer-inbox" title="Ownership offers" description="Someone wants to hand you a project. It's your choice." flush>
      <ul className="hub-member-list">
        {offers.map((offer) => (
          <li key={offer.id} className="hub-transfer-offer">
            <ProjectIcon project={offer.project} size={36} />
            <div className="hn-table-person-text" style={{ flex: 1, minWidth: 0 }}>
              <span>{offer.project.title}</span>
              <span>
                From @{offer.from_user.username} · open until {formatDate(offer.expires_at)}
              </span>
              {offer.message && <q className="hub-transfer-message">{offer.message}</q>}
            </div>
            <div className="hn-cluster">
              <Button variant="ghost" leadingIcon={<X />} disabled={busy === offer.id} onClick={() => void decline(offer)}>
                Decline
              </Button>
              <Button variant="primary" leadingIcon={<Check />} loading={busy === offer.id} onClick={() => void accept(offer)}>
                Accept
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
