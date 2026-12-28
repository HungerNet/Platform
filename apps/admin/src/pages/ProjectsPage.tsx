import { hubUrl } from "@hungernet/api-client";
import { Button, PageHeader, Tabs, usePageTitle } from "@hungernet/ui";
import { ArrowUpRight } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { CollectionsTab } from "./projects/CollectionsTab";
import { DirectoryTab } from "./projects/DirectoryTab";
import { ProjectsTab } from "./projects/ProjectsTab";
import { ReportsTab } from "./projects/ReportsTab";
import { TaxonomyTab } from "./projects/TaxonomyTab";

export function ProjectsPage() {
  usePageTitle("Projects", "HungerNet Admin");
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? "projects";
  return (
    <>
      <PageHeader
        title="Projects"
        description="Moderation for every project and the official directory. Owners create and edit projects on hungernet.dev."
        actions={
          <Button asChild trailingIcon={<ArrowUpRight />}>
            <a href={hubUrl("/projects")}>Open directory</a>
          </Button>
        }
      />
      <Tabs
        aria-label="Project moderation"
        value={tab}
        onValueChange={(value) => {
          const next = new URLSearchParams();
          if (value !== "projects") next.set("tab", value);
          setParams(next, { replace: true });
        }}
        items={[
          { value: "projects", label: "All projects", content: <ProjectsTab /> },
          { value: "reports", label: "Reports", content: <ReportsTab /> },
          { value: "directory", label: "Directory order", content: <DirectoryTab /> },
          { value: "collections", label: "Featured collections", content: <CollectionsTab /> },
          { value: "taxonomy", label: "Tags & labels", content: <TaxonomyTab /> },
        ]}
      />
    </>
  );
}
