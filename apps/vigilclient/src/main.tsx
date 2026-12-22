import { startApp } from "@hungernet/auth";
import "@hungernet/styles";
import "./vigil.css";
import { App } from "./App";

// Signing in is optional and only on this website. The Vigil app itself has no accounts and
// never asks for one; nothing here is needed to download or use it.
startApp("vigilclient", <App />);
