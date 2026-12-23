/** What the choices about notifications are called, on every site that shows them. */
import type { ReleaseEmails, ReleaseVersions } from "@hungernet/types";

export const RELEASE_EMAIL_LABELS: Record<ReleaseEmails | "off", string> = {
  instant: "For each release",
  daily: "Daily summary",
  weekly: "Weekly summary",
  off: "No emails",
};

export const RELEASE_VERSION_LABELS: Record<ReleaseVersions, string> = {
  all: "All versions",
  stable: "Stable versions",
};
