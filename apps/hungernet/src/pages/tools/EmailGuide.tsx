import { adminUrl } from "@hungernet/api-client";
import { canAccessAdmin, useAuth } from "@hungernet/auth";
import { Breadcrumbs, Button, Callout, Card, CopyField, Field, Input, PageHeader, SegmentedControl, usePageTitle } from "@hungernet/ui";
import { RotateCcw } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { PAGES } from "../../sitePages";
import { Guide } from "./parts";

/** Cloudflare API tokens: made for a user, or for a whole account. */
const TOKEN = /^cf[ua]t_./;
const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

/**
 * Gmail "Send mail as" guide for Cloudflare Email Routing.
 *
 * The SMTP token is a credential: it is kept in component memory only. It is never written to the
 * URL, storage or any request (the previous version put it in the query string, which leaked it
 * into history, referrers and logs).
 */
export function EmailGuide() {
  usePageTitle(PAGES["/tools/email"].title);
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const provider = params.get("provider") === "hungernet" ? "hungernet" : "cloudflare";
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [name, setName] = useState(params.get("name") ?? "");
  const [token, setToken] = useState("");
  const [generated, setGenerated] = useState(false);
  const [showErrors, setShowErrors] = useState(false);

  const validEmail = EMAIL.test(email.trim());
  const validName = name.trim().length > 0;
  const validToken = TOKEN.test(token.trim());
  const ready = validEmail && validName && validToken;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready) {
      setShowErrors(true);
      return;
    }
    // Only non-secret fields are kept in the URL (and never in the `password` param anymore).
    setParams({ provider, email: email.trim(), name: name.trim() }, { replace: true });
    setGenerated(true);
  };

  const reset = () => {
    setGenerated(false);
    setToken("");
    setShowErrors(false);
  };

  return (
    <div className="hn-container hn-container--narrow hub-page">
      <Breadcrumbs items={[{ label: "Tools", to: "/tools" }, { label: "Email setup" }]} />
      <div style={{ height: "var(--space-4)" }} />
      <PageHeader
        title="Send mail as your domain"
        description="Set up Gmail to send from your custom address through Cloudflare's SMTP relay."
        actions={
          !generated && (
            <SegmentedControl
              aria-label="Who manages the domain"
              value={provider}
              onValueChange={(value) => setParams({ provider: value }, { replace: true })}
              options={[
                { value: "cloudflare", label: "My Cloudflare" },
                { value: "hungernet", label: "HungerNet-managed" },
              ]}
            />
          )
        }
      />
      {canAccessAdmin(user) && user?.permissions?.includes("admin.email.manage") && (
        <div style={{ marginBottom: "var(--space-5)" }}>
          <Callout tone="info" title="Setting up the platform's own email?">
            This guide is for a personal mailbox. Password resets and alerts use the token you add under{" "}
            <a href={adminUrl("/email/connections")}>Admin, Email, Connections</a>.
          </Callout>
        </div>
      )}
      {!generated ? (
        <Card>
          <form className="hn-stack" style={{ gap: "var(--space-4)" }} onSubmit={submit} noValidate>
            <Field label="Email address" error={showErrors && !validEmail ? "Enter a valid email address" : undefined}>
              <Input type="email" value={email} placeholder="you@example.com" autoComplete="email" onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Display name" error={showErrors && !validName ? "Name can't be empty" : undefined}>
              <Input value={name} placeholder="Jane Doe" autoComplete="name" onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field
              label="SMTP API token"
              hint="Starts with cfut_ or cfat_. It stays in this tab only. It isn't saved, sent anywhere or added to the link."
              error={showErrors && !validToken ? "The token must begin with cfut_ or cfat_" : undefined}
            >
              <Input type="password" mono value={token} placeholder="cfut_…" autoComplete="off" spellCheck={false} onChange={(e) => setToken(e.target.value)} />
            </Field>
            <div>
              <Button type="submit" variant="primary">
                Generate guide
              </Button>
            </div>
          </form>
        </Card>
      ) : (
        <div className="hn-stack" style={{ gap: "var(--space-5)" }}>
          <p className="hn-muted">
            Guide for <strong>{email}</strong>.
          </p>
          <Card title="1. Turn on forwarding">
            <p className="hn-muted">
              {provider === "hungernet"
                ? "Before you can receive mail at your domain, forwarding must be enabled. Send your address to a HungerNet admin on Discord and they'll set it up. Cloudflare then emails you a verification link. Open it and approve the request."
                : "Before you can receive mail at your domain, enable forwarding in the Cloudflare dashboard under Email → Email Routing. Cloudflare emails you a verification link. Open it and approve the request."}
            </p>
          </Card>
          <Card title="2. Add the address in Gmail">
            <p className="hn-muted">
              In Gmail, open <strong>Settings → See all settings → Accounts and import → Send mail as → Add another email address</strong>.
            </p>
          </Card>
          <Card title="3. Your details">
            <div className="hub-copy-grid">
              <CopyField label="Name" value={name.trim()} />
              <CopyField label="Email address" value={email.trim()} />
              <CopyField label="Treat as an alias" value="No" />
            </div>
            <p className="hn-hint">Then select Next Step.</p>
          </Card>
          <Card title="4. SMTP server">
            <div className="hub-copy-grid">
              <CopyField label="SMTP server" value="smtp.mx.cloudflare.net" />
              <CopyField label="Port" value="465" />
              <CopyField label="Username" value="api_token" />
              <CopyField label="Password" value={token.trim()} displayValue={`${token.trim().slice(0, 5)}••••••••••••••••`} />
              <CopyField label="Security" value="SSL" />
            </div>
            <p className="hn-hint">Select Add account. Google sends a confirmation email. Open it and confirm.</p>
          </Card>
          <Callout tone="success" title="5. Done">
            You can now send mail from <strong>{email}</strong>
            {provider === "hungernet" ? " using HungerNet's email service." : "."}
          </Callout>
          <div>
            <Button variant="ghost" leadingIcon={<RotateCcw />} onClick={reset}>
              Start over
            </Button>
          </div>
        </div>
      )}
      {!generated && (
        <Guide
          title="How to send from your own domain in Gmail"
          questions={[
            {
              question: "Which SMTP server and port do I enter?",
              answer: (
                <>
                  The server is <code>smtp.mx.cloudflare.net</code>, the port 465 with SSL. The username is <code>api_token</code>, and the password is the token itself.
                </>
              ),
            },
            {
              question: "Where do mails to my address arrive?",
              answer: "In the inbox that Cloudflare Email Routing forwards them to. Forwarding only covers receiving; the SMTP relay is what lets you answer from the same address.",
            },
            {
              question: "What happens to the token I enter?",
              answer: "It stays in this tab. It isn't saved, sent anywhere or added to the link, and it's gone when you close or reload the page.",
            },
          ]}
        >
          <p>Gmail can send as another address if it knows a mail server for it. For a domain on Cloudflare, that is Cloudflare&apos;s SMTP relay.</p>
          <ol>
            <li>Turn on Email Routing for the domain in the Cloudflare dashboard, and confirm the address that mail is forwarded to.</li>
            <li>Enter your address, name and token above to get every value that Gmail asks for.</li>
            <li>In Gmail, open Settings → See all settings → Accounts and import → Send mail as → Add another email address, and copy the values there.</li>
            <li>Open the confirmation email from Google and confirm.</li>
          </ol>
        </Guide>
      )}
    </div>
  );
}
