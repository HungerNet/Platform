import { RELEASE_EMAIL_LABELS, RELEASE_VERSION_LABELS, settingsUrl } from "@hungernet/api-client";
import { useApiQuery, useAuth } from "@hungernet/auth";
import type { ProjectSummary, ReleaseEmails, ReleaseVersions, WatchChoices, WatchState } from "@hungernet/types";
import { Button, Menu, MenuItem, MenuLabel, MenuRadio, MenuSeparator, useToast } from "@hungernet/ui";
import { Bell, BellOff, BellRing, ChevronDown, Settings } from "lucide-react";
import { useRef, useState } from "react";
import { signIn } from "./ProjectExtras";

type Email = ReleaseEmails | "off" | "default";
type Versions = ReleaseVersions | "default";

const EMAILS: ReadonlyArray<ReleaseEmails | "off"> = ["instant", "daily", "weekly", "off"];
const VERSIONS: readonly ReleaseVersions[] = ["all", "stable"];

/** Watching a project means hearing about its releases; the menu has what about, and how. */
export function WatchButton({ project }: { project: ProjectSummary }) {
  const { user, client } = useAuth();
  const toast = useToast();
  const path = `/projects/${project.id}/watch`;
  const watch = useApiQuery<WatchState>(user ? path : null);
  const state = watch.data;
  const [busy, setBusy] = useState(false);

  // The menu stays open while someone chooses: choices show at once, and are sent one after
  // another, so that the last one is the one that stays.
  const last = useRef<Promise<unknown>>(Promise.resolve());

  const send = async (method: "PUT" | "DELETE", choices?: WatchChoices) => {
    if (!user) return signIn();
    const before = state;
    if (before && choices) watch.setData({ ...before, ...choices });
    else setBusy(true);
    const request = last.current.then(() => client.request<WatchState>(path, { method, body: choices && JSON.stringify(choices) }));
    const settled = request.catch(() => undefined);
    last.current = settled;
    try {
      const next = await request;
      if (last.current === settled) watch.setData(next);
      if (method === "PUT" && !choices) toast.success(`Watching ${project.title}`, "Press Watching to choose which releases you hear about, and how.");
    } catch (cause) {
      if (before) watch.setData(before);
      toast.error("Couldn't change that", cause instanceof Error ? cause.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  if (!state?.watching) {
    return (
      <Button size="lg" leadingIcon={<Bell />} title="Get notified about new releases" disabled={busy} onClick={() => void send("PUT")}>
        Watch
      </Button>
    );
  }

  const choose = (choices: Partial<WatchChoices>) => void send("PUT", { email: state.email, versions: state.versions, ...choices });
  const emailsOff = state.default_email === "off";
  return (
    <Menu
      minWidth="17rem"
      trigger={
        <Button size="lg" variant="accent" leadingIcon={<BellRing />} trailingIcon={<ChevronDown />} disabled={busy}>
          Watching
        </Button>
      }
    >
      <MenuLabel>Tell me about</MenuLabel>
      <MenuRadio<Versions>
        value={state.versions ?? "default"}
        onValueChange={(versions) => choose({ versions: versions === "default" ? null : versions })}
        options={[
          { value: "default", label: `As in my settings (${RELEASE_VERSION_LABELS[state.default_versions].toLowerCase()})` },
          ...VERSIONS.map((value) => ({ value, label: RELEASE_VERSION_LABELS[value] })),
        ]}
      />
      <MenuSeparator />
      <MenuLabel>Email me</MenuLabel>
      {emailsOff ? (
        <p className="hub-watch-note">Emails about releases are off in your settings.</p>
      ) : (
        <MenuRadio<Email>
          value={state.email ?? "default"}
          onValueChange={(email) => choose({ email: email === "default" ? null : email })}
          options={[
            { value: "default", label: `As in my settings (${RELEASE_EMAIL_LABELS[state.default_email].toLowerCase()})` },
            ...EMAILS.map((value) => ({ value, label: RELEASE_EMAIL_LABELS[value] })),
          ]}
        />
      )}
      <MenuSeparator />
      <MenuItem asChild>
        <a href={settingsUrl("notifications")}>
          <Settings />
          <span>Notification settings</span>
        </a>
      </MenuItem>
      <MenuItem icon={<BellOff />} onSelect={() => void send("DELETE")}>
        Stop watching
      </MenuItem>
    </Menu>
  );
}
