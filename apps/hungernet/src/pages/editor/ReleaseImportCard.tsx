import { useApiQuery, useAuth } from "@hungernet/auth";
import type { ProjectDetail, ReleaseImport, ReleaseSource } from "@hungernet/types";
import { Button, Callout, Card, relativeTime, Select, useConfirm, useToast } from "@hungernet/ui";
import { RefreshCw } from "lucide-react";
import { useState } from "react";

export const SOURCE_LABELS: Record<ReleaseSource, string> = { github: "GitHub", modrinth: "Modrinth" };

const reason = (cause: unknown) => (cause instanceof Error && cause.message ? cause.message : "Please try again.");

/** Releases that add themselves: from the project's GitHub repository or Modrinth page. */
export function ReleaseImportCard({ project, onImported }: { project: ProjectDetail; onImported: () => Promise<void> }) {
  const { client } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const path = `/projects/${project.id}/releases/source`;
  const settings = useApiQuery<ReleaseImport>(path);
  const [busy, setBusy] = useState<"source" | "check" | null>(null);
  const data = settings.data;
  // The rest of the tab works without it.
  if (!data) return null;

  const choose = async (next: ReleaseSource | "none") => {
    const source = next === "none" ? null : next;
    if (source === data.source) return;
    if (source && data.source) {
      const ok = await confirm({
        title: `Import from ${SOURCE_LABELS[source]} instead?`,
        description: `Releases that came from ${SOURCE_LABELS[data.source]} are replaced, except those you edited.`,
        confirmLabel: `Use ${SOURCE_LABELS[source]}`,
      });
      if (!ok) return;
    }
    setBusy("source");
    try {
      const saved = await client.request<ReleaseImport>(path, { method: "PUT", body: JSON.stringify({ source }) });
      settings.setData(saved);
      if (!saved.error) {
        toast.success(source ? `Importing releases from ${SOURCE_LABELS[source]}` : "Releases are no longer imported");
      }
      await onImported();
    } catch (cause) {
      toast.error("Couldn't change that", reason(cause));
    } finally {
      setBusy(null);
    }
  };

  const check = async () => {
    setBusy("check");
    try {
      const checked = await client.post<ReleaseImport>(`/projects/${project.id}/releases/import`);
      settings.setData(checked);
      if (!checked.error) toast.success("Up to date");
      await onImported();
    } catch (cause) {
      toast.error("Couldn't check for releases", reason(cause));
    } finally {
      setBusy(null);
    }
  };

  const sources = [...new Set([...data.available, ...(data.source ? [data.source] : [])])];
  return (
    <Card
      title="Import releases"
      description="New releases there are added here within half an hour, and people watching the project hear about them. A release you edit here is left as you wrote it."
    >
      {sources.length === 0 ? (
        <p className="hn-muted" style={{ margin: 0 }}>
          Add the project&apos;s GitHub or Modrinth link under Details to import its releases.
        </p>
      ) : (
        <div className="hn-stack">
          <div className="hn-cluster" style={{ flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 12rem", maxWidth: "18rem" }}>
              <Select<ReleaseSource | "none">
                aria-label="Import releases from"
                value={data.source ?? "none"}
                onValueChange={(next) => void choose(next)}
                disabled={busy !== null}
                options={[
                  { value: "none", label: "Don't import" },
                  ...sources.map((source) => ({ value: source, label: source === "github" ? "GitHub releases" : "Modrinth versions" })),
                ]}
              />
            </div>
            {data.source && (
              <Button variant="ghost" leadingIcon={<RefreshCw />} loading={busy === "check"} disabled={busy !== null} onClick={() => void check()}>
                Check now
              </Button>
            )}
            {data.source && !data.error && data.checked_at && <span className="hn-subtle">Checked {relativeTime(data.checked_at)}</span>}
          </div>
          {data.source && data.error && (
            <Callout tone="warning" title={`Couldn't import from ${SOURCE_LABELS[data.source]}`}>
              {data.error}
            </Callout>
          )}
        </div>
      )}
    </Card>
  );
}
