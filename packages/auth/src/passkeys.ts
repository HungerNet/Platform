/**
 * Passkeys in the browser. The API makes the options and checks the answer
 * (`backend/app/services/passkeys.py`); this asks the browser for the passkey in between.
 *
 * They're registered for `hungernet.dev`, so they work on hungernet.dev, Account and Admin (and
 * between the ports of `localhost`), not on the product sites' own domains.
 */
import {
  browserSupportsWebAuthn,
  browserSupportsWebAuthnAutofill,
  startAuthentication,
  startRegistration,
  WebAuthnAbortService,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import type { Passkey } from "@hungernet/types";
import type { ApiClient } from "./AuthProvider";

/** The person closed the browser's passkey window, or something else replaced it. */
export class PasskeyCancelledError extends Error {
  constructor() {
    super("No passkey was used.");
    this.name = "PasskeyCancelledError";
  }
}

export const passkeysSupported = () => browserSupportsWebAuthn();

/** Browsers can list passkeys in the username field's suggestions. */
export const passkeyAutofillSupported = () => browserSupportsWebAuthnAutofill();

/** Close a waiting request, e.g. the one behind the username field. */
export const cancelPasskey = () => WebAuthnAbortService.cancelCeremony();

async function ask<T>(prompt: () => Promise<T>): Promise<T> {
  try {
    return await prompt();
  } catch (cause) {
    const name = cause instanceof Error ? cause.name : "";
    // Browsers don't say whether someone cancelled, waited too long or has no passkey here.
    if (name === "NotAllowedError" || name === "AbortError") throw new PasskeyCancelledError();
    if (name === "InvalidStateError") {
      throw new Error("This device already has a passkey for your account.");
    }
    throw new Error("Your browser couldn't use a passkey here.");
  }
}

/** Get a passkey's answer to `path`'s options, and send it to `path`. */
async function prove<T>(client: ApiClient, path: string, autofill = false): Promise<T> {
  const optionsJSON = await client
    .post<PublicKeyCredentialRequestOptionsJSON>(`${path}/options`, {})
    .catch((cause: unknown) => {
      // Nobody asked for anything yet, so there's nothing to report either.
      throw autofill ? new PasskeyCancelledError() : cause;
    });
  const credential = await ask(() => startAuthentication({ optionsJSON, useBrowserAutofill: autofill }));
  return client.post<T>(path, { credential });
}

/** Sign in. With `autofill` it waits in the username field's suggestions until one is picked. */
export function signInWithPasskey(client: ApiClient, { autofill = false } = {}) {
  return prove<{ authenticated: boolean }>(client, "/auth/passkeys/login", autofill);
}

/** Turn on Sudo Mode; returns its status. */
export function confirmWithPasskey<T>(client: ApiClient) {
  return prove<T>(client, "/auth/sudo/passkey");
}

/** Add a passkey to the signed-in account. Needs Sudo Mode. */
export async function createPasskey(client: ApiClient, name?: string): Promise<Passkey> {
  const optionsJSON = await client.post<PublicKeyCredentialCreationOptionsJSON>("/auth/passkeys/options", {});
  const credential = await ask(() => startRegistration({ optionsJSON }));
  return client.post<Passkey>("/auth/passkeys", { credential, name });
}
