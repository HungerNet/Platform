import { useApiQuery } from "@hungernet/auth";
import { ErrorState, Select, Skeleton } from "@hungernet/ui";
import { useSearchParams } from "react-router-dom";
import { withQuery } from "../../lib";
import { PreviewFrame } from "./PreviewFrame";
import { EMAIL_PATH, type EmailOverview, type EmailPreview } from "./types";

interface Template {
  key: string;
  category: string;
  description: string;
}

export function TemplatesTab({ overview }: { overview: EmailOverview }) {
  const [params, setParams] = useSearchParams();
  const templates = useApiQuery<Template[]>(`${EMAIL_PATH}/templates`);
  const app = params.get("app") ?? "all";
  const key = params.get("template") ?? templates.data?.[0]?.key ?? null;
  const preview = useApiQuery<EmailPreview>(
    key && templates.data ? withQuery(`${EMAIL_PATH}/templates/${encodeURIComponent(key)}/preview`, { app }) : null,
    { keepPrevious: true },
  );
  const select = (name: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value === "all") next.delete(name);
    else next.set(name, value);
    setParams(next, { replace: true });
  };

  if (templates.error) return <ErrorState bordered error={templates.error} onRetry={() => void templates.reload()} />;
  return (
    <div className="hn-stack">
      <div className="admin-tab-head">
        <p className="hn-muted">Every message the platform sends, filled in with sample details.</p>
        <Select
          aria-label="Branding"
          className="admin-filter"
          value={app}
          onValueChange={(value) => select("app", value)}
          options={[{ value: "all", label: "HungerNet branding" }, ...Object.entries(overview.apps).map(([value, label]) => ({ value, label }))]}
        />
      </div>
      <div className="admin-collections">
        <div className="hn-card hn-card--flush admin-collections-list" style={{ paddingTop: "var(--space-2)" }}>
          {templates.data ? (
            <ul>
              {templates.data.map((template) => (
                <li key={template.key}>
                  <button type="button" aria-current={template.key === key} onClick={() => select("template", template.key)}>
                    <span>{template.description}</span>
                    <span className="hn-subtle">{overview.categories[template.category] ?? template.category}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div style={{ padding: "var(--space-4)" }}>
              <Skeleton height={240} />
            </div>
          )}
        </div>
        {preview.error ? (
          <ErrorState bordered error={preview.error} onRetry={() => void preview.reload()} />
        ) : preview.data ? (
          <PreviewFrame preview={preview.data} />
        ) : (
          <Skeleton height={480} radius={12} />
        )}
      </div>
    </div>
  );
}
