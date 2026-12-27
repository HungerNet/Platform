import { ApiClientError, limitLabel } from "@hungernet/api-client";
import { useApiQuery, useAuth } from "@hungernet/auth";
import type { AccessLevel } from "@hungernet/types";
import {
  Badge,
  Button,
  Callout,
  Card,
  CodeBlock,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Select,
  SettingsSection,
  Skeleton,
  Switch,
  Tabs,
  ToggleRow,
  useConfirm,
  useToast,
} from "@hungernet/ui";
import { ArrowDown, ArrowUp, Gauge, KeyRound, Pencil, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { formatDate, relativeTime } from "../../lib";
import { HUNGERAPI, LEVELS, type ApiConnection, type ApiConnectionTier, type ApiIssuer, type ApiOverview } from "./types";
import { useChange } from "./useChange";

const PATH = `${HUNGERAPI}/connection`;

/** Where the server is, and the tokens there that make other tokens. */
export function ConnectionTab() {
  const connection = useApiQuery<ApiConnection>(PATH, { refetchInterval: 60_000 });
  const overview = useApiQuery<ApiOverview>(HUNGERAPI);
  const [tier, setTier] = useState<ApiConnectionTier | "new" | null>(null);
  const [adding, setAdding] = useState<ApiConnectionTier | "every" | null>(null);
  const { client } = useAuth();
  const { run, busy, error } = useChange();
  const data = connection.data;
  if (!data) return connection.error ? <ErrorState bordered error={connection.error} onRetry={() => void connection.reload()} /> : <Skeleton height={400} />;

  const move = (index: number, by: number) => {
    const ids = data.tiers.map((item) => item.id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    void run(() => client.put(`${HUNGERAPI}/tiers/order`, { ids }));
  };

  return (
    <>
      <Addresses key={`${data.api_url} ${data.bridge_url}`} connection={data} />
      <SettingsSection
        title="Tiers"
        description="How fast people can read. With a speed of its own, a tier gives each token that much for itself, and one issuer can serve all of them. Without, its tokens share the limit of its issuer's policy."
      >
        {error && <Callout tone="danger">{error}</Callout>}
        {data.tiers.length === 0 && <EmptyState bordered icon={<Gauge />} title="No tiers yet" description="Start with one, such as “Standard”, that's granted right away." />}
        {data.tiers.map((item, index) => (
          <TierCard
            key={item.id}
            tier={item}
            tiers={data.tiers}
            shared={data.shared.length > 0}
            onEdit={() => setTier(item)}
            onAdd={() => setAdding(item)}
            onUp={index > 0 && !busy ? () => move(index, -1) : undefined}
            onDown={index < data.tiers.length - 1 && !busy ? () => move(index, 1) : undefined}
          />
        ))}
        <div>
          <Button leadingIcon={<Plus />} variant={data.tiers.length ? undefined : "primary"} onClick={() => setTier("new")}>
            Add a tier
          </Button>
        </div>
      </SettingsSection>
      <SettingsSection
        title="Issuers for all tiers"
        description="One token on the server that makes those of every tier with a speed of its own. Its policy needs created-tokens.rate-limit, from HungerBridge 5-beta.2."
      >
        {data.shared.length > 0 && !data.hides_players && <Hiding />}
        {data.shared.length > 0 && (
          <Card>
            <div className="hn-stack">
              {data.shared.map((issuer) => (
                <IssuerRow key={issuer.id} issuer={issuer} tiers={data.tiers} />
              ))}
            </div>
          </Card>
        )}
        <div>
          <Button leadingIcon={<KeyRound />} variant={data.shared.length === 0 && data.tiers.length > 0 && data.tiers.every((item) => item.problem) ? "primary" : undefined} onClick={() => setAdding("every")}>
            Add an issuer for all tiers
          </Button>
        </div>
      </SettingsSection>
      {tier && <TierDialog tier={tier === "new" ? null : tier} onClose={() => setTier(null)} />}
      {adding && (
        <IssuerDialog
          tier={adding === "every" ? null : adding}
          tiers={data.tiers}
          nodes={overview.data?.scopes.filter((scope) => scope.level !== "off").map((scope) => scope.node) ?? []}
          onClose={() => setAdding(null)}
        />
      )}
    </>
  );
}

/** Shown while somebody's `/link hide` wouldn't reach the API. */
function Hiding() {
  return (
    <Callout tone="warning" title="Hidden players are still in the API">
      Players who used <code>/link hide</code> are named to every program. HungerNet tells the server to keep them out once an issuer&apos;s policy also has <code>players.hidden</code> and{" "}
      <code>players.hide</code>. That takes HungerBridge 5-beta.2.
    </Callout>
  );
}

function Addresses({ connection }: { connection: ApiConnection }) {
  const { client } = useAuth();
  const toast = useToast();
  const { run, busy, error } = useChange();
  const [apiUrl, setApiUrl] = useState(connection.api_url);
  const [bridgeUrl, setBridgeUrl] = useState(connection.bridge_url ?? "");

  async function save(event: FormEvent) {
    event.preventDefault();
    if (await run(() => client.put(PATH, { api_url: apiUrl, bridge_url: bridgeUrl.trim() || null }))) toast.success("Addresses saved");
  }

  return (
    <SettingsSection title="Addresses" description="Where HungerBridge answers. A new address is only saved if your issuers work there.">
      <form className="hn-stack" onSubmit={(event) => void save(event)}>
        <Field label="Public address" hint="What people put in their programs.">
          <Input required type="url" maxLength={255} value={apiUrl} onChange={(event) => setApiUrl(event.target.value)} />
        </Field>
        <Field label="Address for HungerNet" optional hint="If HungerNet reaches the server another way, such as over a private network. Without encryption only on one.">
          <Input type="url" maxLength={255} placeholder={apiUrl} value={bridgeUrl} onChange={(event) => setBridgeUrl(event.target.value)} />
        </Field>
        {error && <Callout tone="danger">{error}</Callout>}
        <div>
          <Button type="submit" loading={busy} disabled={apiUrl === connection.api_url && bridgeUrl === (connection.bridge_url ?? "")}>
            Save addresses
          </Button>
        </div>
      </form>
    </SettingsSection>
  );
}

function TierCard({
  tier,
  tiers,
  shared,
  onEdit,
  onAdd,
  onUp,
  onDown,
}: {
  tier: ApiConnectionTier;
  tiers: ApiConnectionTier[];
  /** Whether there are issuers for all tiers. */
  shared: boolean;
  onEdit: () => void;
  onAdd: () => void;
  onUp?: () => void;
  onDown?: () => void;
}) {
  const { client } = useAuth();
  const confirm = useConfirm();
  const { run, busy, error } = useChange();
  const remove = async () => {
    const ok = await confirm({ title: `Delete ${tier.name}?`, description: "People can't ask for it any more.", confirmLabel: "Delete tier", tone: "danger" });
    if (ok) await run(() => client.delete(`${HUNGERAPI}/tiers/${tier.id}`));
  };
  return (
    <Card
      title={
        <span className="hn-cluster">
          {tier.name} <Badge>{LEVELS.find((level) => level.value === tier.level)?.label}</Badge>
        </span>
      }
      description={tier.description}
      action={
        <span className="hn-cluster" style={{ justifyContent: "flex-end" }}>
          {tiers.length > 1 && (
            <>
              <Button size="sm" variant="ghost" aria-label={`Move ${tier.name} up`} disabled={!onUp} onClick={onUp} leadingIcon={<ArrowUp />} />
              <Button size="sm" variant="ghost" aria-label={`Move ${tier.name} down`} disabled={!onDown} onClick={onDown} leadingIcon={<ArrowDown />} />
            </>
          )}
          <Button size="sm" variant="ghost" leadingIcon={<Pencil />} aria-label={`Edit ${tier.name}`} onClick={onEdit}>
            Edit
          </Button>
        </span>
      }
      footerAlign="between"
      footer={
        <>
          <Button size="sm" variant="ghost" leadingIcon={<Trash2 />} disabled={busy || tier.issuers.length > 0} onClick={() => void remove()}>
            Delete
          </Button>
          <Button size="sm" leadingIcon={<KeyRound />} onClick={onAdd}>
            Add an issuer
          </Button>
        </>
      }
    >
      <div className="hn-stack">
        {tier.burst !== null && <p className="hn-subtle">Each token: {limitLabel(tier)}.</p>}
        {tier.problem && <Callout tone="warning">{tier.problem}</Callout>}
        {tier.issuers.length === 0 && !tier.problem && shared && <p className="hn-subtle">Its tokens come from the issuers for all tiers.</p>}
        {tier.issuers.map((issuer) => (
          <IssuerRow key={issuer.id} issuer={issuer} tiers={tiers} />
        ))}
        {error && <Callout tone="danger">{error}</Callout>}
      </div>
    </Card>
  );
}

/** Stands for "all tiers" in a list of tiers. */
const EVERY = "every";

function IssuerRow({ issuer, tiers }: { issuer: ApiIssuer; tiers: ApiConnectionTier[] }) {
  const { client } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const { run, busy, error } = useChange();
  const path = `${HUNGERAPI}/issuers/${issuer.id}`;
  const state = issuer.problem ? { tone: "danger" as const, label: "Not working" } : !issuer.enabled ? { tone: "neutral" as const, label: "Paused" } : { tone: "success" as const, label: "Working" };

  const renew = async () => {
    const ok = await confirm({
      title: `Give ${issuer.token_id} a new secret?`,
      description: "HungerNet gets it and keeps it encrypted. The tokens it made go on working, and so does the old secret, for a day. If the old one got out, revoke the issuer instead.",
      confirmLabel: "New secret",
    });
    if (ok && (await run(() => client.post(`${path}/secret`)))) toast.success("The issuer has a new secret");
  };

  const remove = async () => {
    const count = issuer.active_tokens;
    const ok = await confirm({
      title: `Revoke ${issuer.token_id}?`,
      description: `${count ? `The ${count} ${count === 1 ? "token" : "tokens"} it made stop working at once, and their owners are told.` : "It has no tokens out."} It's revoked on the server too. To stop it making new ones only, pause it.`,
      confirmLabel: "Revoke issuer",
      tone: "danger",
      confirmText: count ? issuer.token_id : undefined,
    });
    if (!ok) return;
    let unreachable = "";
    const notRevoked = (cause: unknown) => {
      if (!(cause instanceof ApiClientError) || cause.code !== "issuer_not_revoked") return false;
      unreachable = cause.message;
      return true;
    };
    if (await run(() => client.delete(path), notRevoked)) {
      toast.success("Issuer revoked");
      return;
    }
    if (!unreachable) return;
    const force = await confirm({
      title: "Forget it anyway?",
      description: `${unreachable}. If you forget it here, it and its tokens keep working until you run this on the server's console:`,
      details: <CodeBlock language="console" code={`hb token revoke ${issuer.token_id}`} />,
      confirmLabel: "Forget issuer",
      tone: "danger",
    });
    if (force) await run(() => client.delete(`${path}?force=true`));
  };

  return (
    <div className="admin-issuer">
      <div className="admin-issuer-head">
        <div className="admin-cell-main">
          <strong className="hn-cluster">
            <span className="hn-mono">{issuer.token_id}</span>
            <Badge tone={state.tone} dot>
              {state.label}
            </Badge>
          </strong>
          <span>
            {[
              issuer.token_burst !== null ? `each token ${limitLabel({ burst: issuer.token_burst, rps: issuer.token_rps })} at most` : `${limitLabel(issuer)}, shared`,
              issuer.policy && `policy ${issuer.policy}`,
              `${issuer.active_tokens} of ${issuer.capacity} tokens out`,
              issuer.expires_at && `expires ${formatDate(issuer.expires_at)}`,
              issuer.checked_at && `checked ${relativeTime(issuer.checked_at)}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
        <Switch
          aria-label={`${issuer.token_id} makes new tokens`}
          checked={issuer.enabled}
          disabled={busy}
          onCheckedChange={(enabled) => void run(() => client.patch(path, { enabled }))}
        />
      </div>
      {issuer.problem && <Callout tone="danger">{issuer.problem}</Callout>}
      {issuer.warnings.map((warning) => (
        <Callout key={warning} tone="warning">
          {warning}
        </Callout>
      ))}
      {error && <Callout tone="danger">{error}</Callout>}
      <div className="hn-cluster">
        <Button size="sm" disabled={busy} onClick={() => void run(() => client.post(`${path}/check`))}>
          Check now
        </Button>
        {(tiers.length > 1 || issuer.token_burst !== null) && (
          <Select
            aria-label={`Tier of ${issuer.token_id}`}
            className="admin-filter"
            value={issuer.tier_id ?? EVERY}
            disabled={busy}
            onValueChange={(value) => void run(() => client.patch(path, { tier_id: value === EVERY ? null : value }))}
            options={[
              ...(issuer.token_burst !== null || issuer.tier_id === null ? [{ value: EVERY, label: "All tiers" }] : []),
              ...tiers.map((tier) => ({ value: tier.id, label: tier.name })),
            ]}
          />
        )}
        {issuer.can_renew && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void renew()}>
            New secret
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void remove()}>
          Revoke
        </Button>
      </div>
    </div>
  );
}

function TierDialog({ tier, onClose }: { tier: ApiConnectionTier | null; onClose: () => void }) {
  const { client } = useAuth();
  const { run, busy, error } = useChange();
  const [name, setName] = useState(tier?.name ?? "");
  const [description, setDescription] = useState(tier?.description ?? "");
  const [level, setLevel] = useState<AccessLevel>(tier?.level ?? "auto");
  const [own, setOwn] = useState(tier ? tier.burst !== null : true);
  const [rps, setRps] = useState(String(tier?.rps ?? 5));
  const [burst, setBurst] = useState(String(tier?.burst ?? 20));
  const save = async () => {
    const speed = own ? { burst: Number(burst), rps: Number(rps) } : { burst: null, rps: null };
    const body = { name, description, level, ...speed };
    if (await run(() => (tier ? client.put(`${HUNGERAPI}/tiers/${tier.id}`, body) : client.post(`${HUNGERAPI}/tiers`, body)))) onClose();
  };
  return (
    <Dialog
      open
      title={tier ? `Edit ${tier.name}` : "Add a tier"}
      onOpenChange={(open) => !open && onClose()}
      onSubmit={() => void save()}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={busy}>
            Save
          </Button>
        </>
      }
    >
      <div className="hn-stack">
        <Field label="Name">
          <Input required maxLength={40} placeholder="Standard" value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label="Description" optional hint="Who it's for. The speed is shown by itself.">
          <Input maxLength={300} value={description} onChange={(event) => setDescription(event.target.value)} />
        </Field>
        <Field label="How it's granted">
          <Select<AccessLevel> value={level} onValueChange={setLevel} options={LEVELS} />
        </Field>
        <ToggleRow
          control="switch"
          label="A speed of its own"
          description="Each token gets this for itself. Takes an issuer with created-tokens.rate-limit. Off, its tokens share the limit of its issuer's policy."
          checked={own}
          onCheckedChange={setOwn}
        />
        {own && (
          <div className="admin-form-pair">
            <Field label="Requests a second" hint="In the long run.">
              <Input required type="number" min={1} max={10000} value={rps} onChange={(event) => setRps(event.target.value)} />
            </Field>
            <Field label="Requests at once" hint="After a pause. At least as many as a second.">
              <Input required type="number" min={Number(rps) || 1} max={10000} value={burst} onChange={(event) => setBurst(event.target.value)} />
            </Field>
          </div>
        )}
        {tier && <p className="hn-hint">Tokens people have follow within a few minutes.</p>}
        {error && <Callout tone="danger">{error}</Callout>}
      </div>
    </Dialog>
  );
}

const ISSUER_NODES = ["tokens.create", "tokens.list", "tokens.rotate", "tokens.revoke"];
/** To keep players who hid themselves out of the API. */
const HIDING_NODES = ["players.hidden", "players.hide"];

/** An entry for policies.yaml: the scopes by name, because a wildcard also has what comes later. */
function policy(id: string, nodes: string[], tiers: ApiConnectionTier[]): string {
  const fastest = (values: Array<number | null>, least: number) => Math.max(least, ...values.map((value) => value ?? 0));
  return [
    `  - id: ${id}`,
    "    default-expiry: 0",
    "    # For HungerNet itself.",
    "    rate-limit: {burst: 60, rps: 30}",
    "    created-tokens:",
    "      max: 500",
    "      # The most that one token can get. Tiers give each their own, up to this.",
    `      rate-limit: {burst: ${fastest(tiers.map((tier) => tier.burst), 60)}, rps: ${fastest(tiers.map((tier) => tier.rps), 30)}}`,
    "    permissions:",
    ...[...nodes, ...HIDING_NODES, ...ISSUER_NODES].map((node) => `      - "${node}"`),
  ].join("\n");
}

function IssuerDialog({ tier, tiers, nodes, onClose }: { tier: ApiConnectionTier | null; tiers: ApiConnectionTier[]; nodes: string[]; onClose: () => void }) {
  const { client } = useAuth();
  const toast = useToast();
  const { run, busy, error } = useChange();
  const [how, setHow] = useState<"link" | "secret">("link");
  const [link, setLink] = useState("");
  const [tokenId, setTokenId] = useState("");
  const [secret, setSecret] = useState("");
  const slug = tier ? `hungerapi-${tier.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "tier"}` : "hungerapi";

  const save = async () => {
    const credentials = how === "link" ? { pickup_link: link.trim() } : { token_id: tokenId.trim(), token_secret: secret.trim() };
    if (!(await run(() => client.post(`${HUNGERAPI}/issuers`, { tier_id: tier?.id ?? null, ...credentials })))) return;
    toast.success("Issuer connected");
    onClose();
  };

  return (
    <Dialog
      open
      size="lg"
      title={tier ? `Add an issuer to ${tier.name}` : "Add an issuer for all tiers"}
      description="A token on the server that makes the tokens people get."
      onOpenChange={(open) => !open && onClose()}
      onSubmit={() => void save()}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={busy}>
            Connect
          </Button>
        </>
      }
    >
      <div className="hn-stack">
        <ol className="admin-howto">
          <li>
            Add this under <code>policies:</code> in HungerBridge&apos;s <code>policies.yaml</code>, then run <code>hb reload</code>. An issuer only hands out what it has itself. If one program should get more than 10
            requests a second, raise <code>per-ip</code> in <code>security.yaml</code> too. <code>created-tokens</code> and the two <code>players.hid…</code> lines take HungerBridge 5-beta.2.
            <CodeBlock language="yaml" title="policies.yaml" code={policy(slug, nodes, tiers)} />
          </li>
          <li>
            Run this on the console. For another issuer with the same policy, change the first name.
            <CodeBlock language="console" code={`hb token create ${slug} ${slug}`} />
          </li>
          <li>Paste what it prints. The link works once, for five minutes.</li>
        </ol>
        <Tabs
          value={how}
          onValueChange={setHow}
          aria-label="How to connect it"
          items={[
            {
              value: "link",
              label: "Pickup link",
              content: (
                <Field label="Pickup link">
                  <Input required={how === "link"} autoComplete="off" spellCheck={false} maxLength={1000} placeholder="https://…/pickup/…?passkey=…" value={link} onChange={(event) => setLink(event.target.value)} />
                </Field>
              ),
            },
            {
              value: "secret",
              label: "ID and secret",
              content: (
                <div className="hn-stack">
                  <Field label="Token ID">
                    <Input required={how === "secret"} autoComplete="off" spellCheck={false} maxLength={128} value={tokenId} onChange={(event) => setTokenId(event.target.value)} />
                  </Field>
                  <Field label="Secret" hint="It's kept encrypted and never shown again.">
                    <Input required={how === "secret"} type="password" autoComplete="off" maxLength={200} value={secret} onChange={(event) => setSecret(event.target.value)} />
                  </Field>
                </div>
              ),
            },
          ]}
        />
        {error && <Callout tone="danger">{error}</Callout>}
      </div>
    </Dialog>
  );
}
