import { getDomainConfig } from "@hungernet/api-client";

/** sessionStorage key holding the pending PKCE request for an app. */
export function requestKey(clientId: string) {
  return `hungernet.authorization_request:${clientId}`;
}

export function resolveAccountBaseUrl(accountBaseUrl?: string): string {
  return accountBaseUrl ?? getDomainConfig().account;
}

function encodeBase64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function randomState() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");
}

/** Start the login-first PKCE flow by navigating to the Account app's `/authorize`. */
export async function beginAuthorization(
  clientId: string,
  appName: string,
  accountBaseUrl: string,
  returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`,
) {
  const verifier =
    encodeBase64Url(crypto.getRandomValues(new Uint8Array(32))) +
    encodeBase64Url(crypto.getRandomValues(new Uint8Array(16)));
  const challengeBytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const codeChallenge = encodeBase64Url(new Uint8Array(challengeBytes));
  const state = randomState();
  const redirectUri = new URL("/auth/callback", window.location.origin).toString();
  sessionStorage.setItem(requestKey(clientId), JSON.stringify({ state, verifier, returnTo }));
  const authorizationUrl = new URL("/authorize", accountBaseUrl);
  authorizationUrl.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
    code_challenge: codeChallenge,
    scope: "profile",
    screen_hint: "signin",
    app_name: appName,
  }).toString();
  window.location.assign(authorizationUrl.toString());
}
