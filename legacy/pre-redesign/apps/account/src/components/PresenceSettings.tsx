import { useEffect, useState } from "react";
import { GlassButton, GlassCard, PRESENCE_OPTIONS, PresenceIndicator } from "@hungernet/ui/components";
import { useAuth } from "@hungernet/auth";
import type { PresenceState, PresenceStatus } from "@hungernet/types";

const INVISIBLE_DURATIONS: Array<{ value: string; label: string }> = [
  { value: "60", label: "For 1 hour" },
  { value: "120", label: "For 2 hours" },
  { value: "240", label: "For 4 hours" },
  { value: "480", label: "For 8 hours" },
  { value: "", label: "Until I turn it off" },
];
const CUSTOM_STATUS_MAX = 128;

function formatUntil(value: string | null) {
  if (!value) return "until you turn it off";
  return `until ${new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", weekday: "short" }).format(new Date(value))}`;
}

/** Discord-style status picker (Online, Idle, Do Not Disturb, Invisible) + custom status. */
export function PresenceSettings() {
  const { client, updateUser } = useAuth();
  const [presence, setPresence] = useState<PresenceState | null>(null);
  const [customStatus, setCustomStatus] = useState("");
  const [invisibleFor, setInvisibleFor] = useState("60");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const apply = (next: PresenceState) => {
    setPresence(next);
    setCustomStatus(next.custom_status ?? "");
    updateUser({ presence: next.status, customStatus: next.custom_status });
  };

  useEffect(() => {
    void client
      .get<PresenceState>("/users/me/presence")
      .then(apply)
      .catch(() => setError("Could not load your status."));
  }, [client]);

  async function save(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      apply(await client.request<PresenceState>("/users/me/presence", { method: "PUT", body: JSON.stringify(body) }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update your status.");
    } finally {
      setBusy(false);
    }
  }

  const chooseStatus = (status: PresenceStatus) =>
    void save(
      status === "invisible"
        ? { status, invisible_minutes: invisibleFor ? Number(invisibleFor) : null }
        : { status },
    );

  const statusLength = [...customStatus].length;

  return (
    <GlassCard className="settings-card presence-settings">
      <div className="settings-card-heading">
        <div>
          <h2>Status</h2>
          <p className="muted">Choose how you appear across HungerNet. Idle is also set automatically when you step away.</p>
        </div>
        {presence && (
          <span className="presence-settings-current">
            <PresenceIndicator status={presence.effective} size={10} />
            {presence.status === "invisible"
              ? `Invisible ${formatUntil(presence.invisible_until)}`
              : `Others see you as ${presence.effective === "dnd" ? "Do Not Disturb" : presence.effective}`}
          </span>
        )}
      </div>

      <div className="presence-options" role="radiogroup" aria-label="Presence status">
        {PRESENCE_OPTIONS.map((option) => {
          const selected = presence?.status === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              className={`presence-option${selected ? " is-selected" : ""}`}
              disabled={busy || !presence}
              onClick={() => chooseStatus(option.value)}
            >
              <PresenceIndicator status={option.value} size={14} />
              <span>
                <strong>{option.label}</strong>
                {option.description && <small>{option.description}</small>}
              </span>
            </button>
          );
        })}
      </div>

      <div className="input-row">
        <div className="input-field">
          <label htmlFor="presence-invisible-duration">Invisible duration</label>
          <select
            id="presence-invisible-duration"
            className="input-box"
            value={invisibleFor}
            disabled={busy}
            onChange={(event) => {
              setInvisibleFor(event.target.value);
              if (presence?.status === "invisible") {
                void save({ status: "invisible", invisible_minutes: event.target.value ? Number(event.target.value) : null });
              }
            }}
          >
            {INVISIBLE_DURATIONS.map((option) => (
              <option key={option.label} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <span className="site-meta">Normal presence returns automatically when the time is up.</span>
        </div>
        <form
          className="input-field"
          onSubmit={(event) => {
            event.preventDefault();
            void save({ custom_status: customStatus });
          }}
        >
          <label htmlFor="presence-custom-status">Custom status</label>
          <div className="presence-custom-row">
            <input
              id="presence-custom-status"
              className="input-box"
              value={customStatus}
              placeholder="🚀 Working on HungerNet"
              disabled={busy}
              onChange={(event) => {
                const characters = [...event.target.value];
                setCustomStatus(characters.slice(0, CUSTOM_STATUS_MAX).join(""));
              }}
            />
            <GlassButton variant="primary" size="sm" type="submit" disabled={busy || !presence}>
              Save
            </GlassButton>
            {presence?.custom_status && (
              <GlassButton variant="ghost" size="sm" type="button" disabled={busy} onClick={() => void save({ custom_status: null })}>
                Clear
              </GlassButton>
            )}
          </div>
          <span className="site-meta">
            Text and emoji welcome · {statusLength}/{CUSTOM_STATUS_MAX}
          </span>
        </form>
      </div>
      {error && <p role="alert" className="site-error">{error}</p>}
    </GlassCard>
  );
}
