import { useEffect, useState } from "react";
import { resolveApiBaseUrl } from "@hungernet/api-client";
import { Button, Callout, ErrorState, LoadingState } from "@hungernet/ui";
import { LogIn } from "lucide-react";
import { beginAuthorization, requestKey, resolveAccountBaseUrl } from "./authorization";

export function HungerNetAuthButtons({
  clientId,
  appName,
  accountBaseUrl,
  returnTo = `${window.location.pathname}${window.location.search}`,
}: {
  clientId: string;
  appName: string;
  accountBaseUrl?: string;
  returnTo?: string;
}) {
  const [error, setError] = useState("");
  const startAuthorization = async () => {
    try {
      await beginAuthorization(clientId, appName, resolveAccountBaseUrl(accountBaseUrl), returnTo);
    } catch {
      setError("Secure sign-in could not be started in this browser.");
    }
  };

  return (
    <div className="hn-stack" style={{ gap: "var(--space-3)" }}>
      <Button variant="primary" leadingIcon={<LogIn />} onClick={() => void startAuthorization()}>
        Continue with HungerNet
      </Button>
      {error && <Callout tone="danger">{error}</Callout>}
    </div>
  );
}

/** Mounted at `/auth/callback` in every app: exchanges the PKCE code for an app token. */
export function HungerNetAuthCallback({ clientId }: { clientId: string }) {
  const [error, setError] = useState("");

  useEffect(() => {
    const completeAuthorization = async () => {
      const params = new URLSearchParams(window.location.search);
      const code = params.get("code");
      const returnedState = params.get("state");
      const authorizationError = params.get("error");
      const savedRequest = sessionStorage.getItem(requestKey(clientId));
      if (!returnedState || !savedRequest) {
        setError("The HungerNet authorization response is incomplete.");
        return;
      }
      try {
        const request = JSON.parse(savedRequest) as { state: string; verifier: string; returnTo: string };
        if (request.state !== returnedState) throw new Error("Authorization state did not match.");
        if (authorizationError) {
          sessionStorage.removeItem(requestKey(clientId));
          throw new Error("You cancelled the HungerNet authorization request.");
        }
        if (!code) throw new Error("The HungerNet authorization response is incomplete.");
        const response = await fetch(`${resolveApiBaseUrl()}/auth/token`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            client_id: clientId,
            redirect_uri: new URL("/auth/callback", window.location.origin).toString(),
            code,
            code_verifier: request.verifier,
          }),
        });
        const payload = (await response.json()) as { access_token?: string; message?: string };
        if (!response.ok || !payload.access_token) {
          throw new Error(payload.message ?? "Could not exchange the authorization code.");
        }
        sessionStorage.removeItem(requestKey(clientId));
        const destination =
          request.returnTo.startsWith("/") && !request.returnTo.startsWith("//") ? request.returnTo : "/";
        window.location.replace(destination);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not complete HungerNet authorization.");
      }
    };
    void completeAuthorization();
  }, [clientId]);

  return (
    <main id="main" className="hn-container hn-container--narrow" style={{ flex: 1, display: "flex" }}>
      {error ? (
        <ErrorState
          page
          title="Sign-in didn't finish"
          description={error}
          actions={
            <Button asChild variant="primary">
              <a href="/">Back to the site</a>
            </Button>
          }
        />
      ) : (
        <LoadingState page label="Finishing sign-in…" />
      )}
    </main>
  );
}
