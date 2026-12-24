/** The app as HTML, for scripts/vite-prerender.ts. The options are those of main.tsx. */
import { renderPage } from "@hungernet/auth/prerender";
import { App } from "./App";

export { SITE as site } from "./sitePages";

export const render = (path: string) => renderPage("optifineforfabric", <App />, {}, path);
