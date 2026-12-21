import { hubUrl } from "@hungernet/api-client";
import { Button } from "@hungernet/ui";
import { FileText } from "lucide-react";
import { useEffect, useState } from "react";
import type { ApiClient } from "./AuthProvider";

interface LegalStatus {
  terms_version: string;
  privacy_version: string;
  accepted_terms_version: string | null;
  needs_terms: boolean;
  needs_privacy: boolean;
}

const laterKey = (status: LegalStatus) => `hn-legal-later:${status.terms_version}:${status.privacy_version}`;

function TermsLink() {
  return (
    <a href={hubUrl("/terms")} target="_blank" rel="noreferrer">
      terms of service
    </a>
  );
}

function PrivacyLink() {
  return (
    <a href={hubUrl("/privacy")} target="_blank" rel="noreferrer">
      privacy policy
    </a>
  );
}

/**
 * Asks a signed-in person to accept the current terms of service when they haven't (accounts
 * from before the terms, or after the terms change), and tells them when the privacy policy
 * changed. Versions come from `GET /users/me/legal`; see backend/app/core/legal.py.
 * "Not now" hides it for this tab only, so it returns on the next visit.
 */
export function LegalBanner({ client, userId }: { client: ApiClient; userId: string }) {
  const [status, setStatus] = useState<LegalStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setStatus(null);
    client
      .get<LegalStatus>("/users/me/legal")
      .then((next) => {
        if (!active) return;
        let later = false;
        try {
          later = sessionStorage.getItem(laterKey(next)) === "1";
        } catch {
          /* storage disabled */
        }
        if (!later) setStatus(next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [client, userId]);

  if (!status || (!status.needs_terms && !status.needs_privacy)) return null;

  async function accept() {
    if (!status) return;
    setBusy(true);
    setError("");
    try {
      const next = await client.post<LegalStatus>("/users/me/legal", {
        terms_version: status.needs_terms ? status.terms_version : null,
        privacy_version: status.needs_privacy ? status.privacy_version : null,
      });
      setStatus(next);
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : "That didn't go through. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function later() {
    if (!status) return;
    try {
      sessionStorage.setItem(laterKey(status), "1");
    } catch {
      /* storage disabled */
    }
    setStatus(null);
  }

  const firstTime = status.accepted_terms_version === null;
  let title: string;
  let body;
  if (status.needs_terms && firstTime) {
    title = "Please accept the HungerNet terms";
    body = (
      <>
        HungerNet now has <TermsLink /> and a <PrivacyLink />. Please read them and accept the terms to keep using your account.
      </>
    );
  } else if (status.needs_terms) {
    title = "We've updated our terms of service";
    body = (
      <>
        Please read the new <TermsLink />
        {status.needs_privacy ? (
          <>
            {" "}
            and the updated <PrivacyLink />
          </>
        ) : null}{" "}
        and accept them.
      </>
    );
  } else {
    title = "We've updated our privacy policy";
    body = (
      <>
        Read the updated <PrivacyLink /> to see what changed.
      </>
    );
  }

  return (
    <div className="hn-legal-banner" role="region" aria-label="Terms and privacy">
      <span className="hn-legal-banner-icon" aria-hidden="true">
        <FileText />
      </span>
      <div className="hn-legal-banner-text">
        <strong>{title}</strong>
        <p>{body}</p>
        {error && <p className="hn-legal-banner-error">{error}</p>}
      </div>
      <div className="hn-legal-banner-actions">
        {status.needs_terms ? (
          <>
            <Button variant="ghost" size="sm" disabled={busy} onClick={later}>
              Not now
            </Button>
            <Button variant="primary" size="sm" loading={busy} onClick={() => void accept()}>
              Accept terms
            </Button>
          </>
        ) : (
          <Button variant="primary" size="sm" loading={busy} onClick={() => void accept()}>
            Got it
          </Button>
        )}
      </div>
    </div>
  );
}
