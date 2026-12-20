import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { applySiteTheme, applyThemeMode } from "@hungernet/api-client";
import { AuthProvider, SudoProvider } from "@hungernet/auth";
import { UIProvider } from "@hungernet/ui";
import "@hungernet/styles";
import "./hub.css";
import { App } from "./App";

applySiteTheme("hungernet");
applyThemeMode();

const root = document.getElementById("root");
if (!root) throw new Error("Missing root element");

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <UIProvider>
        <AuthProvider clientId="hungernet" presence>
          <SudoProvider>
            <App />
          </SudoProvider>
        </AuthProvider>
      </UIProvider>
    </BrowserRouter>
  </StrictMode>,
);
