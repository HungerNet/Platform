import { useApiQuery } from "@hungernet/auth";
import { Callout, ErrorState, LoadingState, NavTabs, NotFoundState, PageHeader, usePageTitle } from "@hungernet/ui";
import { Braces, Gamepad2, Wheat } from "lucide-react";
import { Link, Navigate, Route, Routes } from "react-router-dom";
import { useHasPermission } from "../../lib";
import { AccessTab } from "./AccessTab";
import { ConnectionTab } from "./ConnectionTab";
import { FeastAndFamineTab } from "./FeastAndFamineTab";
import { RequestsTab } from "./RequestsTab";
import { ServersTab } from "./ServersTab";
import { TokensTab } from "./TokensTab";
import { HUNGERAPI, MANAGE, REVIEW, type ApiOverview } from "./types";

const SERVERS = "admin.minecraft.manage";
export const HUNGERSMP_PERMISSIONS = [SERVERS, REVIEW, MANAGE];
const API_TABS = ["/hungersmp/requests", "/hungersmp/tokens", "/hungersmp/access", "/hungersmp/connection"];

/** Its part of the sidebar. HungerAPI has several tabs: the link stands for whichever is open. */
export function hungerSmpLinks(can: (permission: string) => boolean, pathname: string) {
  return [
    ...(can(SERVERS)
      ? [
          { to: "/hungersmp/servers", label: "Servers", icon: <Gamepad2 /> },
          { to: "/hungersmp/feast-and-famine", label: "Feast & Famine", icon: <Wheat /> },
        ]
      : []),
    ...(can(REVIEW) || can(MANAGE)
      ? [{ to: API_TABS.find((tab) => pathname.startsWith(tab)) ?? API_TABS[can(REVIEW) ? 0 : 2], label: "HungerAPI", icon: <Braces /> }]
      : []),
  ];
}

/** The servers we watch, and HungerAPI: who may read them, and how. */
export function HungerSmpPage() {
  usePageTitle("Hunger SMP", "HungerNet Admin");
  const can = useHasPermission();
  const servers = can(SERVERS);
  const reviews = can(REVIEW);
  const manages = can(MANAGE);
  const tabs = [
    ...(servers ? [{ to: "/hungersmp/servers", label: "Servers" }, { to: "/hungersmp/feast-and-famine", label: "Feast & Famine" }] : []),
    ...(reviews ? [{ to: "/hungersmp/requests", label: "API requests" }, { to: "/hungersmp/tokens", label: "API tokens" }] : []),
    ...(manages ? [{ to: "/hungersmp/access", label: "API access" }, { to: "/hungersmp/connection", label: "API connection" }] : []),
  ];
  const overview = useApiQuery<ApiOverview>(reviews || manages ? HUNGERAPI : null, { refetchInterval: 60_000 });
  const data = overview.data;
  const items = tabs.map((tab) => (tab.to === "/hungersmp/requests" && data?.pending ? { ...tab, count: data.pending } : tab));

  const api = (tab: (overview: ApiOverview) => React.ReactNode) =>
    data ? (
      <>
        {data.problem && (
          <div style={{ marginBottom: "var(--space-5)" }}>
            <Callout tone="warning" title="Nobody can ask for a token">
              {data.problem} {manages && <Link to="/hungersmp/connection">API connection</Link>}
            </Callout>
          </div>
        )}
        {tab(data)}
      </>
    ) : overview.error ? (
      <ErrorState bordered error={overview.error} onRetry={() => void overview.reload()} />
    ) : (
      <LoadingState label="Loading HungerAPI…" />
    );

  return (
    <>
      <PageHeader title="Hunger SMP" description="The servers HungerNet watches, their Feast & Famine, and HungerAPI, which lets people read them from their own programs." />
      <div style={{ marginBottom: "var(--space-6)" }}>
        <NavTabs aria-label="Hunger SMP sections" items={items} />
      </div>
      <Routes>
        <Route index element={<Navigate to={tabs[0].to} replace />} />
        {servers && <Route path="servers" element={<ServersTab />} />}
        {servers && <Route path="feast-and-famine" element={<FeastAndFamineTab />} />}
        {reviews && <Route path="requests" element={api((found) => <RequestsTab overview={found} />)} />}
        {reviews && <Route path="tokens" element={api((found) => <TokensTab overview={found} />)} />}
        {manages && <Route path="access" element={api(() => <AccessTab />)} />}
        {manages && <Route path="connection" element={api(() => <ConnectionTab />)} />}
        <Route path="*" element={<NotFoundState title="Not found" homeLabel="Back to Hunger SMP" homeTo="/hungersmp" />} />
      </Routes>
    </>
  );
}
