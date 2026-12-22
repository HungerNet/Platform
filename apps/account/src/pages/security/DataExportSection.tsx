import { useAuth, useSudo } from "@hungernet/auth";
import { Button, SettingsSection, useToast } from "@hungernet/ui";
import { Download } from "lucide-react";
import { useState } from "react";
import { failure } from "../../lib";

/** Download everything the account holds, as a zip (`POST /users/me/export`). */
export function DataExportSection() {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    try {
      const { blob, filename } = await withSudo(
        () => client.download("/users/me/export", { method: "POST", body: "{}" }),
        "The file holds everything in your account.",
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename ?? "hungernet-data.zip";
      link.click();
      // The browser may still be starting the download when click() returns.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast.success("Your data was downloaded", link.download);
    } catch (cause) {
      const message = failure(cause, "Your data couldn't be prepared.");
      if (message) toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsSection
      id="data"
      title="Your data"
      description="A zip with your profile, projects, teams, stars, sessions, activity and the images you uploaded."
    >
      <div>
        <Button leadingIcon={<Download />} loading={busy} onClick={() => void download()}>
          Download your data
        </Button>
      </div>
    </SettingsSection>
  );
}
