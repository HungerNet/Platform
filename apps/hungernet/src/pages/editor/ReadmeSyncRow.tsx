import { useAuth } from "@hungernet/auth";
import type { ProjectDetail, ReadmeSource } from "@hungernet/types";
import { Button, Callout, Field, relativeTime, Select, useConfirm, useToast } from "@hungernet/ui";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { errorText } from "./draft";

export const README_LABELS: Record<ReadmeSource, { site: string; text: string }> = {
  github: { site: "GitHub", text: "GitHub README" },
  modrinth: { site: "Modrinth", text: "Modrinth description" },
  pypi: { site: "PyPI", text: "PyPI description" },
};

/** Where the page's text comes from: written here, or the project's text on another site. */
export function ReadmeSyncRow({ project, hasText, onChange }: { project: ProjectDetail; hasText: boolean; onChange: (project: ProjectDetail) => void }) {
  const { client } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState<"source" | "sync" | null>(null);
  const { source = null, available = [], checked_at = null, error = null } = project.readme ?? {};

  const run = async (kind: "source" | "sync", request: () => Promise<ProjectDetail>, done: string) => {
    setBusy(kind);
    try {
      const updated = await request();
      onChange(updated);
      if (!updated.readme?.error) toast.success(done);
    } catch (cause) {
      toast.error(kind === "sync" ? "Couldn't sync the page" : "Couldn't change that", errorText(cause, "Please try again."));
    } finally {
      setBusy(null);
    }
  };

  const choose = async (value: ReadmeSource | "none") => {
    const next = value === "none" ? null : value;
    if (next === source) return;
    // A text that came from another site can be had again.
    if (next && hasText && !source) {
      const ok = await confirm({
        title: `Replace the page with the ${README_LABELS[next].text}?`,
        description: "What's written here now is replaced, and can't be brought back.",
        confirmLabel: "Replace page",
      });
      if (!ok) return;
    }
    await run(
      "source",
      () => client.request<ProjectDetail>(`/projects/${project.id}/readme`, { method: "PUT", body: JSON.stringify({ source: next }) }),
      next ? `The page shows the ${README_LABELS[next].text} now` : "You can write the page here again",
    );
  };

  const sources = [...new Set([...available, ...(source ? [source] : [])])];
  return (
    <div className="hn-stack">
      <Field
        label="Text from"
        hint={
          sources.length === 0
            ? "Add a GitHub, Modrinth or PyPI link under Links and save to use the text from there."
            : source
              ? "Updated once a day."
              : "The README on GitHub, or the description on Modrinth or PyPI, can be shown here and kept up to date."
        }
      >
        <Select<ReadmeSource | "none">
          aria-label="Text from"
          value={source ?? "none"}
          onValueChange={(next) => void choose(next)}
          disabled={busy !== null || sources.length === 0}
          options={[{ value: "none", label: "Written here" }, ...sources.map((item) => ({ value: item, label: README_LABELS[item].text }))]}
        />
      </Field>
      {source && (
        <div className="hn-cluster">
          <Button
            size="sm"
            leadingIcon={<RefreshCw />}
            loading={busy === "sync"}
            disabled={busy !== null}
            onClick={() => void run("sync", () => client.post<ProjectDetail>(`/projects/${project.id}/readme/sync`), "The page is up to date")}
          >
            Sync now
          </Button>
          {!error && <span className="hn-subtle">{checked_at ? `Synced ${relativeTime(checked_at)}` : "Syncs within a few minutes"}</span>}
        </div>
      )}
      {source && error && (
        <Callout tone="warning" title={`Couldn't sync from ${README_LABELS[source].site}`}>
          {error}
        </Callout>
      )}
    </div>
  );
}
