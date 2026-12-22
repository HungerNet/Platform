import { Button, Callout } from "@hungernet/ui";
import { MailWarning } from "lucide-react";
import { useAccount } from "../lib";
import { useResendVerification } from "../pages/EmailForm";

/** On every settings page until the account's address is confirmed. */
export function VerifyEmailBanner() {
  const { data: account } = useAccount();
  const { resend, busy } = useResendVerification();
  if (!account?.email || account.email_verified || account.pending_email || !account.email_available) return null;
  return (
    <div style={{ marginBottom: "var(--space-6)" }}>
      <Callout
        tone="warning"
        icon={<MailWarning />}
        title="Confirm your email address"
        action={
          <Button size="sm" loading={busy} onClick={() => void resend()}>
            Send confirmation
          </Button>
        }
      >
        We can't help you back into your account by email until {account.email} is confirmed.
      </Callout>
    </div>
  );
}
