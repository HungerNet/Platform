import { useApiQuery } from "@hungernet/auth";
import { ErrorState, PageHeader, SettingsSection, Skeleton, usePageTitle } from "@hungernet/ui";
import { useAccount } from "../lib";
import { DeleteAccountSection } from "./DeleteAccount";
import { DataExportSection } from "./security/DataExportSection";
import { IdentitiesSection, type IdentityRecord } from "./security/IdentitiesSection";
import { MfaSection } from "./security/MfaSection";
import { PasskeysSection } from "./security/PasskeysSection";
import { PasswordSection } from "./security/PasswordSection";

export function SecurityPage() {
  usePageTitle("Sign-in & security", "HungerNet Account");
  const { data: account, error: accountError, reload: reloadAccount } = useAccount();
  const {
    data: identities,
    error: identitiesError,
    reload: reloadIdentities,
  } = useApiQuery<IdentityRecord[]>("/users/me/identities");
  const reload = async () => {
    await Promise.all([reloadAccount(), reloadIdentities()]);
  };

  const error = accountError ?? identitiesError;
  if (error) return <ErrorState page error={error} onRetry={() => void reload()} title="Couldn't load security settings" />;

  return (
    <>
      <PageHeader title="Sign-in & security" description="Password, passkeys, two-factor authentication, sign-in providers and your data." />
      {account ? <PasswordSection account={account} onChange={reloadAccount} /> : <SectionSkeleton title="Password" />}
      <PasskeysSection />
      {account ? <MfaSection account={account} onChange={reloadAccount} /> : <SectionSkeleton title="Two-factor authentication" />}
      {identities ? (
        <IdentitiesSection identities={identities} onChange={reload} />
      ) : (
        <SectionSkeleton title="Linked sign-in providers" />
      )}
      <DataExportSection />
      {account ? <DeleteAccountSection username={account.username} /> : <SectionSkeleton title="Delete account" />}
    </>
  );
}

function SectionSkeleton({ title }: { title: string }) {
  return (
    <SettingsSection title={title}>
      <Skeleton height={36} />
      <Skeleton height={36} width="60%" />
    </SettingsSection>
  );
}
