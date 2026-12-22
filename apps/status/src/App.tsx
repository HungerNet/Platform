import { EcosystemFooter, HungerNetLogo, NotFoundState, SiteHeader, ThemeToggle } from "@hungernet/ui";
import { Route, Routes } from "react-router-dom";
import { Status } from "./pages/Status";

export function App() {
  return (
    <div className="hn-site">
      <SiteHeader brand={<HungerNetLogo suffix="Status" />} brandLabel="HungerNet status" actions={<ThemeToggle />} container="default" />
      <main id="main" className="hn-site-main">
        <Routes>
          <Route path="/" element={<Status />} />
          <Route path="*" element={<NotFoundState homeLabel="Back to the status page" />} />
        </Routes>
      </main>
      <EcosystemFooter current="status" container="default" />
    </div>
  );
}
