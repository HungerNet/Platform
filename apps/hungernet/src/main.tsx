import { startApp } from "@hungernet/auth";
import "@hungernet/styles";
import "./hub.css";
import { App } from "./App";

startApp("hungernet", <App />, { platform: true });
