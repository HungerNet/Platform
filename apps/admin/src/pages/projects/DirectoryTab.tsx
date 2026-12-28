import { useApiQuery, useAuth } from "@hungernet/auth";
import type { ProjectSummary } from "@hungernet/types";
import { Button, Card, EmptyState, ErrorState, IconButton, ProjectIcon, Skeleton, useConfirm, useToast } from "@hungernet/ui";
import { ArrowUpToLine } from "lucide-react";
import { useState } from "react";
import { SortableList } from "../../components/SortableList";
import { failure } from "../../lib";

const PATH = "/admin/directory-order";

/** The order hungernet.dev/projects has until someone picks another. */
export function DirectoryTab() {
  const { client } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const saved = useApiQuery<ProjectSummary[]>(PATH);
  /** The new order, until it's saved. */
  const [moved, setMoved] = useState<ProjectSummary[] | null>(null);
  const [saving, setSaving] = useState(false);
  const items = moved ?? saved.data;

  const put = async (project_ids: string[]) => {
    saved.setData(await client.request<ProjectSummary[]>(PATH, { method: "PUT", body: JSON.stringify({ project_ids }) }));
    setMoved(null);
  };

  const save = async () => {
    if (!moved) return;
    setSaving(true);
    try {
      await put(moved.map((project) => project.id));
      toast.success("Order saved");
    } catch (cause) {
      toast.error("Couldn't save the order", failure(cause, "Please try again.") ?? undefined);
    } finally {
      setSaving(false);
    }
  };

  const reset = () =>
    confirm({
      title: "Sort by last update?",
      description: "The order you made is lost, and the directory shows the last updated project first.",
      confirmLabel: "Sort by last update",
      tone: "danger",
      onConfirm: () => put([]),
    });

  if (saved.error && !items) return <ErrorState bordered error={saved.error} onRetry={() => void saved.reload()} />;
  if (!items) return <Skeleton height={240} />;
  if (items.length === 0) return <EmptyState bordered title="The directory is empty" />;

  return (
    <Card
      title="Order"
      description="How hungernet.dev/projects is sorted until someone picks another order. New projects are added at the end."
      action={
        <Button variant="ghost" disabled={saving} onClick={() => void reset()}>
          Sort by last update
        </Button>
      }
      footer={
        <>
          <Button variant="ghost" disabled={!moved || saving} onClick={() => setMoved(null)}>
            Discard
          </Button>
          <Button variant="primary" loading={saving} disabled={!moved} onClick={() => void save()}>
            Save order
          </Button>
        </>
      }
    >
      <SortableList
        items={items}
        getId={(project) => project.id}
        onReorder={setMoved}
        handleLabel={(project) => project.title}
        disabled={saving}
        renderItem={(project) => (
          <div className="hn-cluster" style={{ justifyContent: "space-between", flexWrap: "nowrap", gap: 2 }}>
            <div className="hn-table-person">
              <ProjectIcon project={project} size={28} />
              <div className="hn-table-person-text">
                <span>{project.title}</span>
                <span className="hn-mono">{project.slug}</span>
              </div>
            </div>
            {project !== items[0] && (
              <IconButton
                size="sm"
                label={`Move ${project.title} to the top`}
                icon={<ArrowUpToLine />}
                disabled={saving}
                onClick={() => setMoved([project, ...items.filter((item) => item !== project)])}
              />
            )}
          </div>
        )}
      />
    </Card>
  );
}
