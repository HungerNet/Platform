import { startApp } from "@hungernet/auth";
import "@hungernet/styles";
import "./admin.css";
import { App } from "./App";

startApp("admin", <App />, { platform: true });
