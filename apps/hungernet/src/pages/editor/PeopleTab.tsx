import { useAuth } from "@hungernet/auth";
import type { ProjectDetail } from "@hungernet/types";
import { Avatar, Badge, Button, Card, IconButton, Input, useConfirm, useToast } from "@hungernet/ui";
import { Trash2, UserPlus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { TeamCard } from "../EditorExtras";
import { TransferCard } from "../Transfers";
import { errorText } from "./draft";

export function PeopleTab({ project, onChange }: { project: ProjectDetail; onChange: (p: ProjectDetail) => void }) {
  const { client, user } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const isOwner = project.viewer_role === "owner" || project.viewer_role === "moderator";

  const add = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      onChange(await client.post<ProjectDetail>(`/projects/${project.id}/members`, { username: username.trim().replace(/^@/, ""), role: "maintainer" }));
      toast.success(`@${username.replace(/^@/, "")} can now edit ${project.title}`);
      setUsername("");
    } catch (cause) {
      toast.error("Couldn't add maintainer", errorText(cause, "Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (name: string) => {
    const self = name === user?.username;
    const ok = await confirm({
      title: self ? `Leave ${project.title}?` : `Remove @${name}?`,
      description: self ? "You won't be able to edit this project anymore." : "They won't be able to edit this project anymore.",
      confirmLabel: self ? "Leave project" : "Remove",
      tone: "danger",
      onConfirm: async () => {
        const updated = await client.delete<ProjectDetail>(`/projects/${project.id}/members/${encodeURIComponent(name)}`);
        if (!self) onChange(updated);
      },
    });
    if (ok && self) navigate("/me/projects", { replace: true });
  };

  return (
    <div className="hub-editor-form">
      <TeamCard project={project} onChange={onChange} />
      <Card title="People" description="Add as many maintainers as you like. They can edit everything except people, transfer and deletion." flush>
        <ul className="hub-member-list">
          {(project.owners ?? []).map((person) => (
            <li key={person.username}>
              <Avatar src={person.avatar_url} name={person.display_name} size={36} />
              <div className="hn-table-person-text" style={{ flex: 1 }}>
                <span>{person.display_name}</span>
                <span>@{person.username}</span>
              </div>
              <Badge tone={person.role === "owner" ? "solid" : "neutral"}>{person.role === "owner" ? "Owner" : "Maintainer"}</Badge>
              {person.role !== "owner" && (isOwner || person.username === user?.username) && (
                <IconButton label={person.username === user?.username ? "Leave project" : `Remove @${person.username}`} icon={<Trash2 />} onClick={() => void remove(person.username)} />
              )}
            </li>
          ))}
        </ul>
      </Card>
      {isOwner && (
        <Card title="Add a maintainer">
          <form className="hn-cluster" style={{ flexWrap: "nowrap" }} onSubmit={add}>
            <Input aria-label="Username" placeholder="username" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} />
            <Button type="submit" leadingIcon={<UserPlus />} loading={busy} disabled={!username.trim()}>
              Add
            </Button>
          </form>
        </Card>
      )}
      <TransferCard project={project} onChange={onChange} />
    </div>
  );
}
