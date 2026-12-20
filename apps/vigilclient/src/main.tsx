import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { applySiteTheme } from "@hungernet/api-client";
import { UIProvider } from "@hungernet/ui";
import "@hungernet/styles";
import "./vigil.css";
import { App } from "./App";

applySiteTheme("vigilclient");

const root = document.getElementById("root");
if (!root) throw new Error("Missing root element");

// Vigil needs no HungerNet account, so there is no AuthProvider and no sign-in UI here.
createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <UIProvider>
        <App />
      </UIProvider>
    </BrowserRouter>
  </StrictMode>,
);
