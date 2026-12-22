import { startApp } from "@hungernet/auth";
import "@hungernet/styles";
import "./account.css";
import { App } from "./App";

startApp("account", <App />, { platform: true });
