import { useAuth } from "@hungernet/auth";
import type { ProjectDetail } from "@hungernet/types";
import { Button, Callout, relativeTime, ToggleRow, useConfirm, useToast } from "@hungernet/ui";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { errorText } from "./draft";

/** Shows the README of the project's GitHub repository as its page. */
export function ReadmeSyncRow({ project, hasText, onChange }: { project: ProjectDetail; hasText: boolean; onChange: (project: ProjectDetail) => void }) {
  const { client } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState<"toggle" | "sync" | null>(null);
  const { enabled = false, available = false, checked_at = null, error = null } = project.readme ?? {};

  const run = async (kind: "toggle" | "sync", request: () => Promise<ProjectDetail>, done: string) => {
    setBusy(kind);
    try {
      const updated = await request();
      onChange(updated);
      if (!updated.readme?.error) toast.success(done);
    } catch (cause) {
      toast.error(kind === "sync" ? "Couldn't sync the README" : "Couldn't change that", errorText(cause, "Please try again."));
    } finally {
      setBusy(null);
    }
  };

  const toggle = async (next: boolean) => {
    if (next && hasText) {
      const ok = await confirm({
        title: "Replace the page with the README?",
        description: "What's written here now is replaced by the README from GitHub, and can't be brought back.",
        confirmLabel: "Use the README",
      });
      if (!ok) return;
    }
    await run(
      "toggle",
      () => client.request<ProjectDetail>(`/projects/${project.id}/readme`, { method: "PUT", body: JSON.stringify({ enabled: next }) }),
      next ? "The page shows the README now" : "The README is no longer synced",
    );
  };

  return (
    <div className="hn-stack">
      <ToggleRow
        control="switch"
        label="Sync with the GitHub README"
        description={
          available || enabled
            ? "Shows README.md from the linked repository here, updated once a day."
            : "Add the project's GitHub repository under Links and save to use its README.md here."
        }
        checked={enabled}
        disabled={busy !== null || (!available && !enabled)}
        onCheckedChange={(next) => void toggle(next)}
      />
      {enabled && (
        <div className="hn-cluster">
          <Button
            size="sm"
            leadingIcon={<RefreshCw />}
            loading={busy === "sync"}
            disabled={busy !== null}
            onClick={() => void run("sync", () => client.post<ProjectDetail>(`/projects/${project.id}/readme/sync`), "The README is up to date")}
          >
            Sync now
          </Button>
          {!error && <span className="hn-subtle">{checked_at ? `Synced ${relativeTime(checked_at)}` : "Syncs within a few minutes"}</span>}
        </div>
      )}
      {enabled && error && (
        <Callout tone="warning" title="Couldn't sync the README">
          {error}
        </Callout>
      )}
    </div>
  );
}
