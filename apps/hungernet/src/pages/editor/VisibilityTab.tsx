import { projectPath } from "@hungernet/api-client";
import { useAuth, useSudo } from "@hungernet/auth";
import type { ProjectDetail, ProjectState } from "@hungernet/types";
import { Badge, Button, Callout, Card, useConfirm, useToast } from "@hungernet/ui";
import { BadgeCheck, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { errorText } from "./draft";
import { LISTING_LABELS, LISTING_TONES, STATE_LABELS, STATE_TONES } from "./labels";

export function VisibilityTab({ project, onChange }: { project: ProjectDetail; onChange: (p: ProjectDetail) => void }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const confirm = useConfirm();
  const toast = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<ProjectState | null>(null);
  const isOwner = project.viewer_role === "owner" || project.viewer_role === "moderator";
  const official = project.listing === "official";

  const change = async (state: ProjectState) => {
    setBusy(state);
    try {
      const updated = await client.post<ProjectDetail>(`/projects/${project.id}/state`, { state });
      onChange(updated);
      toast.success(`Project is now ${STATE_LABELS[updated.state].toLowerCase()}`);
    } catch (cause) {
      toast.error("Couldn't change visibility", errorText(cause, "Please try again."));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    const ok = await confirm({
      title: `Delete ${project.title}?`,
      description: "The page, its media and its links are deleted for everyone. To hide it instead, archive or unlist it.",
      confirmLabel: "Delete project",
      tone: "danger",
      confirmText: project.slug,
      onConfirm: () => withSudo(() => client.delete(`/projects/${project.id}`), "Deleting a project can't be undone."),
    });
    if (ok) {
      toast.success(`${project.title} deleted`);
      navigate("/me/projects", { replace: true });
    }
  };

  const options: Array<{ state: ProjectState; title: string; description: string }> = [
    {
      state: "published",
      title: "Published",
      description: official
        ? "Listed in the official directory and search, and shown on your profile."
        : "Shown on your profile. Anyone can view it.",
    },
    { state: "unlisted", title: "Unlisted", description: "Anyone with the link can view it, but it isn't listed anywhere." },
    { state: "draft", title: "Draft", description: "Only you, maintainers and moderators can see it." },
    { state: "archived", title: "Archived", description: "Hidden everywhere. Kept for reference; you can restore it any time." },
  ];

  return (
    <div className="hub-editor-form">
      <Card title="Visibility" flush>
        <ul className="hub-state-list">
          {options.map((option) => {
            const current = project.state === option.state;
            return (
              <li key={option.state} data-current={current || undefined}>
                <div style={{ flex: 1 }}>
                  <strong>{option.title}</strong>
                  <p className="hn-muted">{option.description}</p>
                </div>
                {current ? (
                  <Badge tone={STATE_TONES[project.state]} dot>
                    Current
                  </Badge>
                ) : (
                  <Button size="sm" loading={busy === option.state} disabled={busy !== null} onClick={() => void change(option.state)}>
                    Switch
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
      <DirectoryCard project={project} onChange={onChange} canManage={isOwner} />
      {(project.can_delete ?? isOwner) && (
        <Card title="Delete project" description="Permanent. Moderators can't undo it.">
          <div>
            <Button variant="danger-soft" leadingIcon={<Trash2 />} onClick={() => void remove()}>
              Delete project
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

/** A place in the official directory: separate from visibility, and what permissions control. */
function DirectoryCard({ project, onChange, canManage }: { project: ProjectDetail; onChange: (p: ProjectDetail) => void; canManage: boolean }) {
  const { client } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const listing = project.listing ?? "personal";
  const access = project.directory_access;

  const request = async (next: "personal" | "official") => {
    setBusy(true);
    try {
      const updated = await client.post<ProjectDetail>(`/projects/${project.id}/listing`, { listing: next });
      onChange(updated);
      if (updated.listing === "requested") toast.success("Sent for review", "A HungerNet moderator will look at it. It stays on your profile meanwhile.");
      else if (updated.listing === "official") toast.success("Added to the official directory");
      else toast.success(listing === "requested" ? "Request withdrawn" : "Removed from the official directory");
    } catch (cause) {
      toast.error("Couldn't change the listing", errorText(cause, "Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const leave = async () => {
    const ok = await confirm({
      title: "Leave the official directory?",
      description:
        access === "direct"
          ? "The project moves back to your profile. You can list it again at any time."
          : "The project moves back to your profile. Getting it listed again needs another review.",
      confirmLabel: "Leave directory",
    });
    if (ok) await request("personal");
  };

  let body: ReactNode;
  let action: ReactNode = null;
  if (listing === "official") {
    body = "Listed in the official HungerNet directory and search, at " + projectPath(project) + ".";
    if (canManage) action = <Button size="sm" variant="ghost" disabled={busy} onClick={() => void leave()}>Leave directory</Button>;
  } else if (listing === "requested") {
    body = "Waiting for a HungerNet moderator. It stays on your profile meanwhile, and you can keep editing.";
    if (canManage) action = <Button size="sm" variant="ghost" loading={busy} onClick={() => void request("personal")}>Withdraw request</Button>;
  } else if (access === "none") {
    body = "Personal projects live on your profile. A place in the official directory needs permission from a HungerNet admin.";
  } else {
    body =
      access === "direct"
        ? "Personal projects live on your profile. You can add this one to the official directory and search."
        : "Personal projects live on your profile. Ask for a place in the official directory; a moderator reviews it.";
    if (canManage) {
      action = (
        <Button size="sm" leadingIcon={<BadgeCheck />} loading={busy} onClick={() => void request("official")}>
          {access === "direct" ? "Add to directory" : "Request listing"}
        </Button>
      );
    }
  }

  return (
    <Card title="Official directory" action={<Badge tone={LISTING_TONES[listing]} dot>{LISTING_LABELS[listing]}</Badge>}>
      {project.listing_note && listing === "personal" && (
        <Callout tone="warning" title="Note from a HungerNet moderator">
          {project.listing_note}
        </Callout>
      )}
      <div className="hn-cluster" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
        <p className="hn-muted" style={{ flex: "1 1 18rem", margin: 0 }}>{body}</p>
        {action}
      </div>
    </Card>
  );
}
