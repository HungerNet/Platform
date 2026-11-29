import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { applySiteTheme } from "@hungernet/api-client";
import { AuthProvider } from "@hungernet/auth";
import "../../../packages/styles/src/sites/index.css";
import "./styles/overrides.css";
import "../../../packages/styles/src/sites/platform.css";
import { App } from "./App";

// <html> already carries data-site/data-theme (see index.html) so the first paint is themed;
// this keeps the attributes in sync with the shared site registry.
applySiteTheme("optifineforfabric");

const root = document.getElementById("root");
if (!root) throw new Error("Missing root element");

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider clientId="optifineforfabric">
        <App />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
