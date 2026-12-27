import { apiDocsUrl, lifetimeLabel, limitLabel, strictest } from "@hungernet/api-client";
import { useApiQuery, useAuth, useRefresh } from "@hungernet/auth";
import type { AccessLevel, ApiRequest, HungerApiCatalogue, MyHungerApi } from "@hungernet/types";
import { Badge, Button, Callout, ErrorState, Field, Input, PageHeader, RadioCards, SettingsSection, Skeleton, Textarea, ToggleRow, usePageTitle, useToast } from "@hungernet/ui";
import { ArrowLeft } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { failure } from "../lib";
import { HUNGERAPI, Obstacles } from "./HungerApiPage";

const LEVEL_NOTES: Partial<Record<AccessLevel, string>> = { review: "Reviewed", reason: "Needs a reason" };

function LevelBadge({ level }: { level: AccessLevel }) {
  const note = LEVEL_NOTES[level];
  return note ? <Badge tone={level === "reason" ? "warning" : "neutral"}>{note}</Badge> : null;
}

const labelled = (label: ReactNode, level: AccessLevel) => (
  <span className="hn-cluster">
    {label} <LevelBadge level={level} />
  </span>
);

export function HungerApiRequestPage() {
  usePageTitle("Ask for a token", "HungerNet Account");
  const mine = useApiQuery<MyHungerApi>(HUNGERAPI);
  const again = (useLocation().state as { again?: ApiRequest } | null)?.again;
  return (
    <>
      <PageHeader
        eyebrow={
          <Link to="/hungerapi" className="hn-cluster">
            <ArrowLeft size={14} aria-hidden="true" /> HungerAPI
          </Link>
        }
        title="Ask for a token"
        description="Choose only what your program needs. You can always ask for another token later."
      />
      {mine.error && !mine.data ? (
        <ErrorState bordered error={mine.error} onRetry={() => void mine.reload()} />
      ) : !mine.data ? (
        <Skeleton height={320} />
      ) : mine.data.obstacles.length > 0 ? (
        <Obstacles items={mine.data.obstacles} />
      ) : (
        <RequestForm catalogue={mine.data.catalogue} again={again} />
      )}
    </>
  );
}

function RequestForm({ catalogue, again }: { catalogue: HungerApiCatalogue; again?: ApiRequest }) {
  const { client } = useAuth();
  const toast = useToast();
  const refresh = useRefresh();
  const navigate = useNavigate();
  const [name, setName] = useState(again?.name ?? "");
  const [scopes, setScopes] = useState(() => {
    const offered = catalogue.scopes.filter((scope) => (again ? again.scopes.includes(scope.node) : scope.preselected));
    return new Set(offered.map((scope) => scope.node));
  });
  const [tierId, setTierId] = useState(() => (catalogue.tiers.find((tier) => tier.id === again?.tier_id) ?? catalogue.tiers[0]).id);
  const [days, setDays] = useState(() => (catalogue.lifetimes.find((item) => item.days === again?.days) ?? catalogue.lifetimes[0]).days);
  const [reason, setReason] = useState(again?.reason ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const groups = [...new Set(catalogue.scopes.map((scope) => scope.group))];
  const level = strictest([
    ...catalogue.scopes.filter((scope) => scopes.has(scope.node)).map((scope) => scope.level),
    ...catalogue.tiers.filter((tier) => tier.id === tierId).map((tier) => tier.level),
    ...catalogue.lifetimes.filter((item) => item.days === days).map((item) => item.level),
  ]);
  const short = level === "reason" && reason.trim().length < catalogue.min_reason_length;

  const toggle = (node: string, on: boolean) =>
    setScopes((current) => {
      const next = new Set(current);
      if (on) next.add(node);
      else next.delete(node);
      return next;
    });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const request = await client.post<ApiRequest>(`${HUNGERAPI}/requests`, { name, scopes: [...scopes], tier_id: tierId, days, reason: reason.trim() || null });
      toast.success(
        request.status === "approved" ? "Your token is ready" : "Request sent",
        request.status === "approved" ? "Collect it when you can save the secret." : "We'll tell you when someone has answered.",
      );
      await refresh(HUNGERAPI);
      void navigate("/hungerapi");
    } catch (cause) {
      setError(failure(cause, "Your request couldn't be sent. Try again.") ?? "");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)}>
      <SettingsSection title="What it's for" description="So that you can tell your tokens apart, and we know what's reading the server.">
        <Field label="Name">
          <Input required maxLength={60} placeholder="Status page" value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
      </SettingsSection>
      <SettingsSection
        title="What it can read"
        description={
          <>
            Nothing here can change the server. <a href={apiDocsUrl()}>What each one gives you</a>
          </>
        }
      >
        {groups.map((group) => (
          <fieldset key={group} className="acc-scope-group">
            <legend>{group}</legend>
            {catalogue.scopes
              .filter((scope) => scope.group === group)
              .map((scope) => (
                <ToggleRow
                  key={scope.node}
                  label={labelled(scope.label, scope.level)}
                  description={scope.description}
                  checked={scopes.has(scope.node)}
                  onCheckedChange={(on) => toggle(scope.node, on)}
                />
              ))}
          </fieldset>
        ))}
      </SettingsSection>
      <SettingsSection title="How fast" description="How many requests the server answers before it asks you to wait.">
        <RadioCards
          aria-label="How fast"
          value={tierId}
          onValueChange={setTierId}
          options={catalogue.tiers.map((tier) => ({
            value: tier.id,
            label: labelled(tier.name, tier.level),
            description: [limitLabel(tier), tier.description].filter(Boolean).join(". "),
          }))}
        />
      </SettingsSection>
      <SettingsSection title="How long" description="We remind you before it expires.">
        <RadioCards
          aria-label="How long"
          value={String(days)}
          onValueChange={(value) => setDays(Number(value))}
          columns={2}
          options={catalogue.lifetimes.map((item) => ({ value: String(item.days), label: labelled(lifetimeLabel(item.days), item.level) }))}
        />
      </SettingsSection>
      <SettingsSection title="Why" description="What you're building, and why it needs what you chose.">
        <Field
          label="Reason"
          optional={level !== "reason"}
          hint={level === "reason" ? `Needed for what you chose: at least ${catalogue.min_reason_length} characters.` : "It helps whoever answers your request."}
        >
          <Textarea required={level === "reason"} rows={4} maxLength={2000} value={reason} onChange={(event) => setReason(event.target.value)} />
        </Field>
        <Callout tone={level === "auto" ? "success" : "info"}>
          {level === "auto" ? "You'll get this one right away." : "Someone from the Hunger SMP team looks at this request first. We'll tell you when they have."}
        </Callout>
        {error && <Callout tone="danger">{error}</Callout>}
        <div className="hn-cluster">
          <Button type="submit" variant="primary" loading={busy} disabled={!name.trim() || scopes.size === 0 || short}>
            {level === "auto" ? "Get the token" : "Send request"}
          </Button>
          <Button asChild variant="ghost">
            <Link to="/hungerapi">Cancel</Link>
          </Button>
        </div>
      </SettingsSection>
    </form>
  );
}
