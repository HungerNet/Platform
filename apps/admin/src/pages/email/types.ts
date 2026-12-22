import type { BadgeTone } from "@hungernet/ui";

export interface EmailSettings {
  enabled: boolean;
  sign_in_alerts: boolean;
  error_alert_recipients: string[];
  retention_days: number;
  recipient_hourly_limit: number;
}

export interface EmailDay {
  /** YYYY-MM-DD, UTC. */
  day: string;
  sent: number;
  failed: number;
  other: number;
}

export interface EmailOverview {
  available: boolean;
  problem: string | null;
  worker_running: boolean;
  worker_last_run_at: string | null;
  development_drop: boolean;
  settings: EmailSettings;
  queued: number;
  oldest_queued_at: string | null;
  failed_last_day: number;
  sent_last_day: number;
  days: EmailDay[];
  apps: Record<string, string>;
  categories: Record<string, string>;
}

export type TransportKind = "cloudflare" | "smtp";
export type SmtpSecurity = "tls" | "starttls" | "none";

export interface Transport {
  id: string;
  name: string;
  kind: TransportKind;
  enabled: boolean;
  cloudflare_account_id: string | null;
  delivery_method: "smtp" | "api";
  fallback_enabled: boolean;
  smtp_host: string | null;
  smtp_port: number | null;
  smtp_security: SmtpSecurity | null;
  smtp_username: string | null;
  has_secret: boolean;
  sender_count: number;
  last_verified_at: string | null;
  last_used_at: string | null;
  last_error: string | null;
  created_at: string;
}

export interface CheckStep {
  name: string;
  ok: boolean;
  detail: string;
}

export interface ConnectionCheck {
  ok: boolean;
  steps: CheckStep[];
}

export interface CloudflareInspection extends ConnectionCheck {
  owner: string | null;
  expires_on: string | null;
  account_id: string | null;
  accounts: Array<{ id: string; name: string }>;
}

export interface SendingDomain {
  zone_id: string;
  zone_name: string;
  /** Missing until the domain is set up for sending. */
  tag: string | null;
  name: string;
  enabled: boolean;
  created: string | null;
}

export interface DnsRecord {
  type: string | null;
  name: string | null;
  content: string | null;
  priority: number | null;
  ttl: number | null;
}

export interface Sender {
  id: string;
  transport_id: string;
  address: string;
  display_name: string;
  reply_to: string | null;
  apps: string[];
  categories: string[];
  is_default: boolean;
  enabled: boolean;
  created_at: string;
}

export type MessageStatus = "queued" | "sending" | "sent" | "failed" | "cancelled" | "suppressed" | "expired";

export interface EmailMessage {
  id: string;
  created_at: string;
  status: MessageStatus;
  category: string;
  template: string;
  app_id: string | null;
  user_id: string | null;
  to_address: string;
  from_address: string | null;
  subject: string;
  provider: string | null;
  provider_message_id: string | null;
  attempts: number;
  max_attempts: number;
  next_attempt_at: string | null;
  expires_at: string | null;
  sent_at: string | null;
  last_error: string | null;
}

export interface Suppression {
  id: string;
  address: string;
  reason: string;
  note: string | null;
  created_at: string;
}

export interface CloudflareSuppression {
  id: string;
  email: string | null;
  reason: string | null;
  read_only: boolean;
  created_at: string | null;
  expires_at: string | null;
  note: string | null;
  scope: string;
}

export interface EmailPreview {
  subject: string;
  html: string;
  text: string;
}

export const MESSAGE_STATUS: Record<MessageStatus, { label: string; tone: BadgeTone }> = {
  queued: { label: "Queued", tone: "neutral" },
  sending: { label: "Sending", tone: "accent" },
  sent: { label: "Sent", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  suppressed: { label: "Suppressed", tone: "warning" },
  expired: { label: "Expired", tone: "warning" },
};

export const EMAIL_PATH = "/admin/email";
