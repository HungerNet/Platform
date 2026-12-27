import { lifetimeLabel, settingsUrl } from "@hungernet/api-client";
import { useApiQuery, useAuth } from "@hungernet/auth";
import type { AccessLevel, ApiLifetime } from "@hungernet/types";
import { Button, Callout, Checkbox, ErrorState, Field, IconButton, Input, Select, SettingsSection, Skeleton, Textarea, ToggleRow, useToast } from "@hungernet/ui";
import { Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { HUNGERAPI, LEVELS, type AdminScope, type ApiSettings } from "./types";
import { useChange } from "./useChange";

const PATH = `${HUNGERAPI}/settings`;

/** What people can ask for, who can ask, and what happens then. */
export function AccessTab() {
  const settings = useApiQuery<ApiSettings>(PATH);
  if (settings.data) return <Form key={settings.data.updated_at} settings={settings.data} />;
  if (settings.error) return <ErrorState bordered error={settings.error} onRetry={() => void settings.reload()} />;
  return <Skeleton height={400} />;
}

/** Number fields, by section. A blank one isn't 0, so the text is kept until it's saved. */
const NUMBERS = {
  max_tokens: { label: "Tokens per person", min: 1, max: 50, hint: "Requests that wait count too." },
  max_pending: { label: "Waiting requests per person", min: 1, max: 10, hint: undefined },
  min_account_days: { label: "Account age (days)", min: 0, max: 365, hint: "0 lets new accounts ask." },
  wait_days: { label: "Wait after a denial (days)", min: 0, max: 365, hint: "0 lets them ask again at once." },
  min_reason_length: { label: "Shortest reason (characters)", min: 1, max: 500, hint: "For what needs one." },
  collect_days: { label: "Time to collect (days)", min: 1, max: 90, hint: "Then an approval lapses." },
  expiry_notice_days: { label: "Remind before the end (days)", min: 0, max: 90, hint: "0 sends no reminder." },
} as const;
type NumberKey = keyof typeof NUMBERS;

function Form({ settings }: { settings: ApiSettings }) {
  const { client } = useAuth();
  const toast = useToast();
  const { run, busy, error } = useChange();
  const [draft, setDraft] = useState(settings);
  const [numbers, setNumbers] = useState(() => Object.fromEntries(Object.keys(NUMBERS).map((key) => [key, String(settings[key as NumberKey])])) as Record<NumberKey, string>);
  const update = (patch: Partial<ApiSettings>) => setDraft((current) => ({ ...current, ...patch }));
  const setScope = (node: string, patch: Partial<AdminScope>) => update({ scopes: draft.scopes.map((scope) => (scope.node === node ? { ...scope, ...patch } : scope)) });

  async function save(event: FormEvent) {
    event.preventDefault();
    const saved = await run(() =>
      client.put<ApiSettings>(PATH, {
        enabled: draft.enabled,
        intro: draft.intro,
        lifetimes: draft.lifetimes,
        demo: draft.demo,
        require_verified_email: draft.require_verified_email,
        require_linked_player: draft.require_linked_player,
        notify_reviewers: draft.notify_reviewers,
        ...Object.fromEntries(Object.entries(numbers).map(([key, value]) => [key, Number(value)])),
        scopes: Object.fromEntries(
          draft.scopes.map(({ node, level, preselected, description, default_description }) => [
            node,
            { level, preselected: preselected && level !== "off", description: description.trim() === default_description ? null : description },
          ]),
        ),
      }),
    );
    if (saved) toast.success("HungerAPI settings saved", "New requests follow them. Tokens people have don't change.");
  }

  const number = (key: NumberKey) => {
    const { label, min, max, hint } = NUMBERS[key];
    return (
      <Field key={key} label={label} hint={hint}>
        <Input required type="number" min={min} max={max} value={numbers[key]} onChange={(event) => setNumbers((current) => ({ ...current, [key]: event.target.value }))} />
      </Field>
    );
  };
  const groups = [...new Set(draft.scopes.map((scope) => scope.group))];

  return (
    <form onSubmit={(event) => void save(event)}>
      <SettingsSection title="Requests" description="What people see is at account.hungernet.dev, under HungerAPI.">
        <ToggleRow
          control="switch"
          label="Take requests"
          description="Off closes the form. Tokens people have keep working."
          checked={draft.enabled}
          onCheckedChange={(enabled) => update({ enabled })}
        />
        <ToggleRow
          control="switch"
          label="Tell reviewers about new requests"
          description="Everyone who can answer them, by email and under the bell. Each can turn it off for themselves."
          checked={draft.notify_reviewers}
          onCheckedChange={(notify_reviewers) => update({ notify_reviewers })}
        />
        <ToggleRow
          control="switch"
          label="Let anyone try it"
          description="hungersmp.com/api can ask the server what's granted right away, such as who's online, without an account."
          checked={draft.demo}
          onCheckedChange={(demo) => update({ demo })}
        />
        <Field label="Introduction" optional hint="Markdown, above the tokens and on hungersmp.com/api. For rules, or news.">
          <Textarea rows={3} maxLength={5000} value={draft.intro ?? ""} onChange={(event) => update({ intro: event.target.value })} />
        </Field>
        <p className="hn-hint">
          <a href={settingsUrl("hungerapi")}>See it as a member</a>
        </p>
      </SettingsSection>

      <SettingsSection
        title="Scopes"
        description="What a token can read. A request is as strict as its strictest part: if one thing is reviewed, all of it is. Nothing that changes the server can be offered."
      >
        {groups.map((group) => (
          <fieldset key={group} className="admin-perm-group">
            <legend>{group}</legend>
            {draft.scopes
              .filter((scope) => scope.group === group)
              .map((scope) => (
                <ScopeRow key={scope.node} scope={scope} onChange={(patch) => setScope(scope.node, patch)} />
              ))}
          </fieldset>
        ))}
      </SettingsSection>

      <SettingsSection title="How long tokens last" description="The choices people have. Speed tiers are under API connection.">
        <Lifetimes items={draft.lifetimes} onChange={(lifetimes) => update({ lifetimes })} />
      </SettingsSection>

      <SettingsSection title="Who can ask" description="Checked when they ask and when they collect.">
        <ToggleRow
          control="switch"
          label="Confirmed email address"
          checked={draft.require_verified_email}
          onCheckedChange={(require_verified_email) => update({ require_verified_email })}
        />
        <ToggleRow
          control="switch"
          label="Linked player"
          description="Only people who play on Hunger SMP."
          checked={draft.require_linked_player}
          onCheckedChange={(require_linked_player) => update({ require_linked_player })}
        />
        <div className="admin-form-pair">{(["min_account_days", "wait_days", "max_tokens", "max_pending"] as const).map(number)}</div>
      </SettingsSection>

      <SettingsSection title="Along the way">
        <div className="admin-form-pair">{(["min_reason_length", "collect_days", "expiry_notice_days"] as const).map(number)}</div>
      </SettingsSection>

      <div className="hn-stack admin-save-bar">
        {error && <Callout tone="danger">{error}</Callout>}
        <div>
          <Button type="submit" variant="primary" loading={busy}>
            Save
          </Button>
        </div>
      </div>
    </form>
  );
}

function ScopeRow({ scope, onChange }: { scope: AdminScope; onChange: (patch: Partial<AdminScope>) => void }) {
  const [editing, setEditing] = useState(false);
  const offered = scope.level !== "off";
  return (
    <div className="admin-scope">
      <div className="admin-scope-text">
        <strong>
          {scope.label} <code>{scope.node}</code>
        </strong>
        {editing ? (
          <Input
            aria-label={`Description of ${scope.label}`}
            maxLength={200}
            placeholder={scope.default_description}
            value={scope.description}
            onChange={(event) => onChange({ description: event.target.value })}
          />
        ) : (
          <span>
            {scope.description}{" "}
            <button type="button" className="admin-text-button" aria-label={`Change the description of ${scope.label}`} onClick={() => setEditing(true)}>
              Change
            </button>
          </span>
        )}
        {scope.warning && <span className={offered ? "admin-scope-warning" : undefined}>{scope.warning}</span>}
      </div>
      <Select<AccessLevel> aria-label={`${scope.label}: how it's granted`} className="admin-level" value={scope.level} onValueChange={(level) => onChange({ level })} options={LEVELS} />
      <label className="admin-scope-pick">
        <Checkbox
          aria-label={`${scope.label}: ticked in the form`}
          disabled={!offered}
          checked={offered && scope.preselected}
          onCheckedChange={(preselected) => onChange({ preselected })}
        />
        <span aria-hidden="true">Ticked in the form</span>
      </label>
    </div>
  );
}

function Lifetimes({ items, onChange }: { items: ApiLifetime[]; onChange: (items: ApiLifetime[]) => void }) {
  const [days, setDays] = useState("");
  const wanted = Number(days);
  const valid = days !== "" && Number.isInteger(wanted) && wanted >= 0 && wanted <= 3650 && !items.some((item) => item.days === wanted);
  const add = () => {
    if (!valid) return;
    onChange([...items, { days: wanted, level: "review" as const }].sort((a, b) => (a.days || Infinity) - (b.days || Infinity)));
    setDays("");
  };
  return (
    <>
      {items.map((item) => (
        <div key={item.days} className="admin-scope">
          <div className="admin-scope-text">
            <strong>{lifetimeLabel(item.days)}</strong>
          </div>
          <Select<AccessLevel>
            aria-label={`${lifetimeLabel(item.days)}: how it's granted`}
            className="admin-level"
            value={item.level}
            onValueChange={(level) => onChange(items.map((other) => (other === item ? { ...item, level } : other)))}
            options={LEVELS}
          />
          <IconButton size="sm" label={`Remove ${lifetimeLabel(item.days)}`} icon={<Trash2 />} disabled={items.length === 1} onClick={() => onChange(items.filter((other) => other !== item))} />
        </div>
      ))}
      {items.length < 8 && (
        <div className="hn-cluster" style={{ alignItems: "flex-end" }}>
          <Field label="Add a choice (days)" hint="0 never expires.">
            <Input
              type="number"
              min={0}
              max={3650}
              value={days}
              onChange={(event) => setDays(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                add();
              }}
            />
          </Field>
          <Button leadingIcon={<Plus />} disabled={!valid} onClick={add} style={{ marginBottom: "1.6rem" }}>
            Add
          </Button>
        </div>
      )}
    </>
  );
}
