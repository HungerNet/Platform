import { resolveApiBaseUrl } from "@hungernet/api-client";
import { Unreachable, useAuth } from "@hungernet/auth";
import { Button, ErrorState, LoadingState, usePageTitle } from "@hungernet/ui";
import { useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { AppChip, SignInPage } from "./SignInPage";

interface AuthorizationDetails {
  client_id: string;
  app_name: string;
  app_origin?: string;
  scope: string;
  first_party?: boolean;
}

/**
 * `/authorize` — the PKCE authorization step for HungerNet apps.
 *
 * All registered apps are first-party, so a signed-in user is sent straight back to the app
 * (the grant is recorded and can be revoked under Connected apps). Signed-out users see the
 * neutral sign-in screen with the requesting app as a chip.
 */
export function AuthorizePage() {
  const { status, unreachable, user, client } = useAuth();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const clientId = searchParams.get("client_id") ?? "";
  const redirectUri = searchParams.get("redirect_uri") ?? "";
  const state = searchParams.get("state") ?? "";
  const codeChallenge = searchParams.get("code_challenge") ?? "";
  const screenHint = searchParams.get("screen_hint");
  const [details, setDetails] = useState<AuthorizationDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const started = useRef(false);
  usePageTitle(details ? `Continue to ${details.app_name}` : "Authorize", "HungerNet Account");

  useEffect(() => {
    let active = true;
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(state) || !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)) {
      setError("The sign-in request is incomplete or invalid. Go back to the app and try again.");
      setLoading(false);
      return;
    }
    const params = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, scope: "profile" });
    fetch(`${resolveApiBaseUrl()}/auth/authorize?${params}`, { credentials: "include" })
      .then(async (response) => {
        const payload = (await response.json()) as AuthorizationDetails & { message?: string };
        if (!response.ok) throw new Error(payload.message ?? "This app could not be verified.");
        if (active) setDetails(payload);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "This app could not be verified.");
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [clientId, redirectUri, state, codeChallenge]);

  const approve = async () => {
    setBusy(true);
    setError("");
    try {
      const payload = await client.post<{ redirect_to: string }>("/auth/authorize", {
        client_id: clientId,
        redirect_uri: redirectUri,
        state,
        code_challenge: codeChallenge,
      });
      window.location.assign(payload.redirect_to);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not continue to this app.");
      setBusy(false);
    }
  };

  // First-party apps: no consent prompt once signed in.
  useEffect(() => {
    if (details?.first_party && user && !started.current) {
      started.current = true;
      void approve();
    }
    // approve is stable for the lifetime of this request
  }, [details, user]);

  const cancel = () => {
    try {
      const destination = new URL(redirectUri);
      destination.searchParams.set("error", "access_denied");
      destination.searchParams.set("state", state);
      window.location.assign(destination.toString());
    } catch {
      window.location.assign("/");
    }
  };

  if (unreachable && !loading) return <Unreachable page />;
  if (loading || status === "loading") return <LoadingState page label="Checking the sign-in request…" />;

  if (!details) {
    return (
      <main id="main" className="hn-container hn-container--narrow" style={{ flex: 1, display: "flex" }}>
        <ErrorState
          page
          title="We couldn't verify this app"
          description={error || "The sign-in request is incomplete or expired."}
          actions={
            <Button asChild>
              <a href="/profile">Go to your account</a>
            </Button>
          }
        />
      </main>
    );
  }

  if (!user) {
    return (
      <SignInPage
        returnPath={`${location.pathname}${location.search}`}
        initialMode={screenHint === "signup" ? "register" : "signin"}
        context={<AppChip name={details.app_name} origin={details.app_origin} />}
      />
    );
  }

  if (error) {
    return (
      <main id="main" className="hn-container hn-container--narrow" style={{ flex: 1, display: "flex" }}>
        <ErrorState
          page
          title={`Couldn't continue to ${details.app_name}`}
          description={error}
          actions={
            <>
              <Button onClick={cancel}>Back to {details.app_name}</Button>
              <Button variant="primary" loading={busy} onClick={() => void approve()}>
                Try again
              </Button>
            </>
          }
        />
      </main>
    );
  }

  return <LoadingState page label={`Continuing to ${details.app_name}…`} />;
}
