import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { applySiteTheme } from "@hungernet/api-client";
import { AuthProvider } from "@hungernet/auth";
import { UIProvider } from "@hungernet/ui";
import "@hungernet/styles";
import "./portfolio.css";
import { App } from "./App";

applySiteTheme("ifamished");

const root = document.getElementById("root");
if (!root) throw new Error("Missing root element");

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <UIProvider>
        <AuthProvider clientId="ifamished">
          <App />
        </AuthProvider>
      </UIProvider>
    </BrowserRouter>
  </StrictMode>,
);
