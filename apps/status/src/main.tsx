import { applyThemeMode } from "@hungernet/api-client";
import "@hungernet/styles";
import { ErrorBoundary, UIProvider } from "@hungernet/ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import "./status.css";

// Not `startApp`: that signs in and reports errors through the API, and this site has to work without it.
applyThemeMode();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <UIProvider>
          <App />
        </UIProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
);
