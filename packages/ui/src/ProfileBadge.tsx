import type { ProfileBadge } from "@hungernet/types";
import {
  Award,
  BadgeCheck,
  BookOpen,
  Bot,
  Bug,
  Camera,
  Code,
  Coffee,
  Crown,
  Flag,
  Flame,
  Gamepad2,
  Gem,
  Ghost,
  Gift,
  Globe,
  Hammer,
  Handshake,
  Heart,
  Languages,
  Leaf,
  Map,
  Medal,
  MessageCircle,
  Music,
  Palette,
  PartyPopper,
  Pickaxe,
  Rocket,
  Shield,
  Snowflake,
  Sparkles,
  Star,
  Sword,
  Trophy,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { ComponentProps, CSSProperties } from "react";
import { cx } from "./cx";

/** What a badge can show. The API only takes these; keep `schemas/badge.py` in step. */
export const BADGE_ICONS: Record<string, LucideIcon> = {
  award: Award,
  medal: Medal,
  trophy: Trophy,
  crown: Crown,
  star: Star,
  sparkles: Sparkles,
  gem: Gem,
  heart: Heart,
  shield: Shield,
  "badge-check": BadgeCheck,
  flame: Flame,
  zap: Zap,
  rocket: Rocket,
  gift: Gift,
  party: PartyPopper,
  flag: Flag,
  bug: Bug,
  code: Code,
  hammer: Hammer,
  wrench: Wrench,
  palette: Palette,
  camera: Camera,
  music: Music,
  book: BookOpen,
  languages: Languages,
  message: MessageCircle,
  handshake: Handshake,
  globe: Globe,
  map: Map,
  gamepad: Gamepad2,
  sword: Sword,
  pickaxe: Pickaxe,
  leaf: Leaf,
  snowflake: Snowflake,
  ghost: Ghost,
  bot: Bot,
  coffee: Coffee,
};

type Look = Pick<ProfileBadge, "label" | "color" | "icon">;

/** The icon alone, in the badge's colour. A site from before an icon was added shows an award. */
export function BadgeIcon({ badge, size = 13 }: { badge: Pick<Look, "color" | "icon">; size?: number }) {
  const Icon = BADGE_ICONS[badge.icon] ?? Award;
  return <Icon size={size} aria-hidden="true" className="hn-profile-badge-icon" style={tint(badge.color)} />;
}

/** `null` leaves the colour to the profile's accent. */
function tint(color: string | null): CSSProperties | undefined {
  return color ? ({ "--badge": color } as CSSProperties) : undefined;
}

/** A badge as it looks on a profile. With `onClick` it's a button. */
export function ProfileBadgeChip({ badge, className, style, ...props }: { badge: Look } & ComponentProps<"button">) {
  const shared = { className: cx("hn-profile-badge", className), style: { ...tint(badge.color), ...style } };
  const content = (
    <>
      <BadgeIcon badge={badge} />
      <span>{badge.label}</span>
    </>
  );
  if (!props.onClick) return <span {...shared}>{content}</span>;
  return (
    <button type="button" {...props} {...shared}>
      {content}
    </button>
  );
}
