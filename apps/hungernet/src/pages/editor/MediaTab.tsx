import { useAuth } from "@hungernet/auth";
import type { ProjectDetail } from "@hungernet/types";
import { Button, Card, FileUpload, ProjectIcon, useToast } from "@hungernet/ui";
import { GalleryManager } from "../EditorExtras";
import { errorText } from "./draft";

export function MediaTab({ project, onChange }: { project: ProjectDetail; onChange: (p: ProjectDetail) => void }) {
  const { client } = useAuth();
  const toast = useToast();
  const upload = (kind: "icon" | "banner") => async (file: File, onProgress: (percent: number) => void) => {
    const updated = await client.request<ProjectDetail>(`/projects/${project.id}/media/${kind}`, {
      method: "POST",
      body: file,
      headers: { "Content-Type": file.type },
      onUploadProgress: onProgress,
    });
    onChange(updated);
    toast.success(kind === "icon" ? "Icon updated" : "Banner updated");
  };
  const remove = async (kind: "icon" | "banner") => {
    try {
      onChange(await client.delete<ProjectDetail>(`/projects/${project.id}/media/${kind}`));
      toast.success(kind === "icon" ? "Icon removed" : "Banner removed");
    } catch (cause) {
      toast.error("Couldn't remove the image", errorText(cause, "Please try again."));
    }
  };
  return (
    <div className="hub-editor-form">
      <Card title="Icon" description="Square image, at least 256×256. PNG, JPEG, WebP or GIF up to 8 MB.">
        <div className="hn-cluster" style={{ gap: "var(--space-5)", alignItems: "flex-start" }}>
          <ProjectIcon project={project} size={96} />
          <div style={{ flex: 1, minWidth: "14rem" }} className="hn-stack">
            <FileUpload id="project-icon" accept="image/png,image/jpeg,image/webp,image/gif" maxSizeBytes={8 * 1024 * 1024} hint="Square works best" onUpload={upload("icon")} />
            {project.icon_url && (
              <div>
                <Button size="sm" variant="ghost" onClick={() => void remove("icon")}>
                  Remove icon
                </Button>
              </div>
            )}
          </div>
        </div>
      </Card>
      <Card title="Banner" description="Wide image shown at the top of the project page (about 3:1).">
        {project.banner_url && <img src={project.banner_url} alt="" className="hub-banner-preview" />}
        <FileUpload id="project-banner" accept="image/png,image/jpeg,image/webp,image/gif" maxSizeBytes={8 * 1024 * 1024} hint="1500×500 or larger" onUpload={upload("banner")} />
        {project.banner_url && (
          <div>
            <Button size="sm" variant="ghost" onClick={() => void remove("banner")}>
              Remove banner
            </Button>
          </div>
        )}
      </Card>
      <GalleryManager project={project} onChange={onChange} />
    </div>
  );
}
