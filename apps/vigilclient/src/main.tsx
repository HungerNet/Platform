import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { applySiteTheme } from "@hungernet/api-client";
import { AuthProvider } from "@hungernet/auth";
import { UIProvider } from "@hungernet/ui";
import "@hungernet/styles";
import "./vigil.css";
import { App } from "./App";

applySiteTheme("vigilclient");

const root = document.getElementById("root");
if (!root) throw new Error("Missing root element");

// Signing in is optional and only on this website. The Vigil app itself has no accounts and
// never asks for one; nothing here is needed to download or use it.
createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <UIProvider>
        <AuthProvider clientId="vigilclient">
          <App />
        </AuthProvider>
      </UIProvider>
    </BrowserRouter>
  </StrictMode>,
);
