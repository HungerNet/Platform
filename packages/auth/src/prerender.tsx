/**
 * An app's page as HTML, for scripts/vite-prerender.ts. Runs while a site is built, in Node, so
 * nothing here may end up in the browser's files.
 */
import type { AppId } from "@hungernet/api-client";
import type { ReactNode } from "react";
import { prerender } from "react-dom/static";
import { AppTree, type StartAppOptions } from "./startApp";

export async function renderPage(app: AppId, children: ReactNode, options: StartAppOptions, path: string): Promise<string> {
  let failure: unknown;
  const { prelude } = await prerender(
    <AppTree app={app} options={options} path={path}>
      {children}
    </AppTree>,
    {
      // In one piece: parts that a script moves into place later are lost on readers without one.
      progressiveChunkSize: Infinity,
      onError: (error) => {
        failure ??= error;
      },
    },
  );
  const html = await new Response(prelude).text();
  // The error boundary would turn a page that broke into a message; that must not be published.
  if (failure) throw new Error(`${app}${path} can't be prerendered`, { cause: failure });
  return html;
}
