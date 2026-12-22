import { useApiQuery } from "@hungernet/auth";
import { ErrorState, LoadingState, NavTabs, NotFoundState, PageHeader, usePageTitle } from "@hungernet/ui";
import { Route, Routes } from "react-router-dom";
import { useHasPermission } from "../../lib";
import { ComposeTab } from "./ComposeTab";
import { ConnectionPage } from "./ConnectionPage";
import { ConnectionsTab } from "./ConnectionsTab";
import { OutboxTab } from "./OutboxTab";
import { OverviewTab } from "./OverviewTab";
import { SendersTab } from "./SendersTab";
import { SettingsTab } from "./SettingsTab";
import { SuppressionsTab } from "./SuppressionsTab";
import { TemplatesTab } from "./TemplatesTab";
import { EMAIL_PATH, type EmailOverview } from "./types";

/** Email: connections (Cloudflare or SMTP), who mail comes from, and what was sent. */
export function EmailPage() {
  usePageTitle("Email", "HungerNet Admin");
  const can = useHasPermission();
  const overview = useApiQuery<EmailOverview>(`${EMAIL_PATH}/overview`, { refetchInterval: 60_000 });
  const manages = can("admin.email.manage");
  const writes = can("admin.email.send");
  const data = overview.data;

  return (
    <>
      <PageHeader title="Email" description="Password resets, confirmations, alerts and messages from staff, sent through Cloudflare or any mail server." />
      <div style={{ marginBottom: "var(--space-6)" }}>
        <NavTabs
          aria-label="Email sections"
          items={[
            { to: "/email", end: true, label: "Overview" },
            { to: "/email/connections", label: "Connections" },
            { to: "/email/senders", label: "Senders" },
            { to: "/email/outbox", label: "Outbox" },
            { to: "/email/blocked", label: "Blocked" },
            { to: "/email/templates", label: "Templates" },
            ...(writes ? [{ to: "/email/compose", label: "Compose" }] : []),
            ...(manages ? [{ to: "/email/settings", label: "Settings" }] : []),
          ]}
        />
      </div>
      {!data ? (
        overview.error ? (
          <ErrorState bordered error={overview.error} onRetry={() => void overview.reload()} />
        ) : (
          <LoadingState label="Loading email…" />
        )
      ) : (
        <Routes>
          <Route index element={<OverviewTab overview={data} />} />
          <Route path="connections" element={<ConnectionsTab />} />
          <Route path="connections/:id" element={<ConnectionPage />} />
          <Route path="senders" element={<SendersTab overview={data} />} />
          <Route path="outbox" element={<OutboxTab overview={data} />} />
          <Route path="blocked" element={<SuppressionsTab />} />
          <Route path="templates" element={<TemplatesTab overview={data} />} />
          {writes && <Route path="compose" element={<ComposeTab overview={data} />} />}
          {manages && <Route path="settings" element={<SettingsTab overview={data} />} />}
          <Route path="*" element={<NotFoundState title="Not found" homeLabel="Back to email" homeTo="/email" />} />
        </Routes>
      )}
    </>
  );
}
