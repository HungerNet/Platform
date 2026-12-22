import { useAuth, useSudo } from "@hungernet/auth";
import type { ProjectDetail } from "@hungernet/types";
import { Button, Dialog, DialogClose, Field, Input, Textarea, useToast } from "@hungernet/ui";
import { UserRoundCog } from "lucide-react";
import { useState } from "react";
import { failure } from "../../lib";

export type NoteKind = "decline" | "remove" | "takedown";

const NOTE_COPY: Record<NoteKind, { title: string; description: string; label: string; confirm: string; required: boolean }> = {
  decline: {
    title: "Decline listing request",
    description: "The project goes back to its owner's profile. They'll see your note in the editor.",
    label: "Note to the owner",
    confirm: "Decline",
    required: false,
  },
  remove: {
    title: "Remove from the official directory",
    description: "The project goes back to its owner's profile. They'll see your note in the editor.",
    label: "Note to the owner",
    confirm: "Remove",
    required: false,
  },
  takedown: {
    title: "Take down",
    description: "Hides the project everywhere public, whatever its state, and resolves its open reports. Its editors still see it, with your reason.",
    label: "Reason (shown to the owner)",
    confirm: "Take down",
    required: true,
  },
};

export function NoteDialog({ kind, project, onClose, onSubmit }: { kind: NoteKind; project: ProjectDetail; onClose: () => void; onSubmit: (note: string) => Promise<void> }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const copy = NOTE_COPY[kind];
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={`${copy.title}: ${project.title}`}
      description={copy.description}
      tone={kind === "takedown" ? "danger" : "default"}
      size="sm"
      dismissible={!busy}
      onSubmit={() => {
        setBusy(true);
        void onSubmit(note.trim()).finally(() => setBusy(false));
      }}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={busy}>Cancel</Button>
          </DialogClose>
          <Button type="submit" variant={kind === "takedown" ? "danger" : "primary"} loading={busy} disabled={copy.required && !note.trim()}>
            {copy.confirm}
          </Button>
        </>
      }
    >
      <Field label={copy.label} optional={!copy.required}>
        <Textarea autoFocus rows={4} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Dialog>
  );
}

export function TransferDialog({ project, onClose, onDone }: { project: ProjectDetail; onClose: () => void; onDone: (p: ProjectDetail) => void }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const toast = useToast();
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const updated = await withSudo(() =>
        client.post<ProjectDetail>(`/admin/projects/${project.id}/owner`, { username: username.trim().replace(/^@/, "") }),
      );
      toast.success(`@${username.replace(/^@/, "")} now owns ${project.title}`);
      onDone(updated);
    } catch (cause) {
      const message = failure(cause, "Couldn't transfer ownership.");
      if (message) setError(message);
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={`Transfer ${project.title}`}
      description="The new owner gets full control. The current owner stays on as a maintainer."
      icon={<UserRoundCog />}
      size="sm"
      dismissible={!busy}
      onSubmit={() => void submit()}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={busy}>Cancel</Button>
          </DialogClose>
          <Button type="submit" variant="primary" loading={busy} disabled={!username.trim()}>
            Transfer
          </Button>
        </>
      }
    >
      <Field label="New owner's username" error={error || undefined}>
        <Input autoFocus placeholder="username" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} />
      </Field>
    </Dialog>
  );
}
