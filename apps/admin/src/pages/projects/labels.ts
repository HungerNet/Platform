import type { ProjectListing, ProjectState } from "@hungernet/types";
import { type BadgeTone } from "@hungernet/ui";

export const STATE_LABELS: Record<ProjectState, string> = {
  draft: "Draft",
  published: "Published",
  unlisted: "Unlisted",
  archived: "Archived",
};
export const STATE_TONES: Record<ProjectState, BadgeTone> = {
  draft: "neutral",
  published: "success",
  unlisted: "accent",
  archived: "neutral",
};
export const LISTING_LABELS: Record<ProjectListing, string> = {
  personal: "Personal",
  requested: "Awaiting review",
  official: "Official",
};
export const LISTING_TONES: Record<ProjectListing, BadgeTone> = {
  personal: "neutral",
  requested: "warning",
  official: "accent",
};
