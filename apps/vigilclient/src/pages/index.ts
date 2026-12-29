import { lazy, type ComponentType } from "react";

/** Pages besides the home page come as files of their own. vite.config.ts lets a direct visit fetch its page's file right away. */
const LOADERS = {
  Antivirus: () => import("./Antivirus").then((module) => module.Antivirus),
  Changelog: () => import("./Changelog").then((module) => module.Changelog),
  Checks: () => import("./Checks").then((module) => module.Checks),
  Compatibility: () => import("./Compatibility").then((module) => module.Compatibility),
  Download: () => import("./Download").then((module) => module.Download),
  Features: () => import("./Features").then((module) => module.Features),
  Help: () => import("./Help").then((module) => module.Help),
  Install: () => import("./Install").then((module) => module.Install),
  Privacy: () => import("./Privacy").then((module) => module.Privacy),
};

const RELOADED_KEY = "vg:reloaded";
const RELOAD_AGAIN_MS = 60_000;

/** A tab from before a deployment asks for a file that's gone: the page as it is now has the new one. */
function reloadOnce(error: unknown): Promise<never> {
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED_KEY)) < RELOAD_AGAIN_MS) throw error;
    sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
  } catch {
    // Just reloaded, or there's no way to know: show the error rather than reload forever.
    throw error;
  }
  window.location.reload();
  return new Promise(() => undefined);
}

const page = (load: () => Promise<ComponentType>) => lazy(() => load().then((component) => ({ default: component }), reloadOnce));

export const Antivirus = page(LOADERS.Antivirus);
export const Changelog = page(LOADERS.Changelog);
export const Checks = page(LOADERS.Checks);
export const Compatibility = page(LOADERS.Compatibility);
export const Download = page(LOADERS.Download);
export const Features = page(LOADERS.Features);
export const Help = page(LOADERS.Help);
export const Install = page(LOADERS.Install);
export const Privacy = page(LOADERS.Privacy);

/** Once the first page is up, get the others, so that going to one is instant. */
export function preloadPages(): void {
  const load = () => Object.values(LOADERS).forEach((loader) => void loader().catch(() => undefined));
  if ("requestIdleCallback" in window) window.requestIdleCallback(load, { timeout: 5000 });
  else setTimeout(load, 1500);
}
