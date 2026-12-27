import { apiDocsUrl, lifetimeLabel, limitLabel, usageLabel } from "@hungernet/api-client";
import { useApiQuery, useAuth } from "@hungernet/auth";
import type { ApiRequest, ApiRequestStatus, ApiToken, CollectedApiToken, HungerApiCatalogue, MyHungerApi } from "@hungernet/types";
import {
  Badge,
  Button,
  Callout,
  Card,
  CodeBlock,
  CopyField,
  DescriptionList,
  Dialog,
  EmptyState,
  ErrorState,
  Markdown,
  PageHeader,
  RadioCards,
  SettingsSection,
  Skeleton,
  usePageTitle,
  useConfirm,
  useToast,
  type BadgeTone,
} from "@hungernet/ui";
import { ArrowUpRight, KeyRound, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { failure, formatDate, formatDateTime, relativeTime } from "../lib";

export const HUNGERAPI = "/users/me/hungerapi";

const STATUS: Record<ApiRequestStatus, { label: string; tone: BadgeTone }> = {
  pending: { label: "Waiting for an answer", tone: "warning" },
  approved: { label: "Ready", tone: "success" },
  denied: { label: "Denied", tone: "danger" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
  lapsed: { label: "Not collected in time", tone: "neutral" },
  collected: { label: "Collected", tone: "neutral" },
};

/** Tokens to read the Hunger SMP server with: asking for them, and those you have. */
export function HungerApiPage() {
  usePageTitle("HungerAPI", "HungerNet Account");
  const { client } = useAuth();
  const toast = useToast();
  const mine = useApiQuery<MyHungerApi>(HUNGERAPI);
  const [made, setMade] = useState<CollectedApiToken | null>(null);
  const [busy, setBusy] = useState("");
  const data = mine.data;

  /** One change at a time; says so when it fails. */
  const run = async (id: string, title: string, work: () => Promise<unknown>) => {
    setBusy(id);
    try {
      await work();
      return true;
    } catch (cause) {
      const message = failure(cause, "Please try again.");
      if (message) toast.error(title, message);
      return false;
    } finally {
      setBusy("");
      void mine.reload();
    }
  };
  const collect = (request: ApiRequest) =>
    run(request.id, "Couldn't make your token", async () => setMade(await client.post<CollectedApiToken>(`${HUNGERAPI}/requests/${request.id}/token`)));

  const requests = data?.requests ?? [];
  const waiting = requests.filter((request) => request.status === "approved" || request.status === "pending");
  const answered = requests.filter((request) => !waiting.includes(request));
  const active = data?.tokens.filter((token) => !hasEnded(token)) ?? [];
  const ended = data?.tokens.filter(hasEnded) ?? [];

  return (
    <>
      <PageHeader
        title="HungerAPI"
        description="Read the Hunger SMP server from your own programs: who's online, how it's running, and what happens as it happens."
        actions={
          <Button asChild trailingIcon={<ArrowUpRight />}>
            <a href={apiDocsUrl()}>Guides and examples</a>
          </Button>
        }
      />
      {mine.error && !data ? (
        <ErrorState bordered error={mine.error} onRetry={() => void mine.reload()} />
      ) : !data ? (
        <Skeleton height={240} />
      ) : (
        <>
          {data.catalogue.intro && <Markdown text={data.catalogue.intro} />}
          <SettingsSection title="Your tokens" description={`Up to ${data.catalogue.max_tokens} at a time. A token is a password: whoever has it reads the server as you.`}>
            {waiting.map((request) => (
              <WaitingRequest
                key={request.id}
                request={request}
                catalogue={data.catalogue}
                busy={busy === request.id}
                onCollect={() => void collect(request)}
                onWithdraw={() => void run(request.id, "Couldn't withdraw it", () => client.delete(`${HUNGERAPI}/requests/${request.id}`))}
              />
            ))}
            {active.map((token) => (
              <TokenCard key={token.id} token={token} catalogue={data.catalogue} busy={busy === token.id} run={run} onSecret={setMade} />
            ))}
            {waiting.length + active.length === 0 && <EmptyState bordered icon={<KeyRound />} title="No tokens yet" description="Ask for one, and choose what it may read." />}
            {data.obstacles.length > 0 ? (
              <Obstacles items={data.obstacles} />
            ) : (
              <div>
                <Button asChild variant="primary" leadingIcon={<Plus />}>
                  <Link to="/hungerapi/request">Ask for a token</Link>
                </Button>
              </div>
            )}
          </SettingsSection>
          {answered.length + ended.length > 0 && (
            <SettingsSection title="Earlier" description="Requests that were answered, and tokens that ended.">
              <ul className="account-list">
                {answered.map((request) => (
                  <li key={request.id}>
                    <Card as="div">
                      <div className="account-row">
                        <div className="account-row-text">
                          <strong>
                            {request.name} <Badge tone={STATUS[request.status].tone}>{STATUS[request.status].label}</Badge>
                          </strong>
                          <span>
                            Asked on {formatDate(request.created_at)}
                            {request.decided_at && `, answered on ${formatDate(request.decided_at)}`}
                          </span>
                        </div>
                        {data.obstacles.length === 0 && (
                          <Button asChild size="sm">
                            <Link to="/hungerapi/request" state={{ again: request }}>
                              Ask again
                            </Link>
                          </Button>
                        )}
                      </div>
                      {request.message && <blockquote className="acc-quote">{request.message}</blockquote>}
                    </Card>
                  </li>
                ))}
                {ended.map((token) => (
                  <li key={token.id}>
                    <Card as="div">
                      <div className="account-row-text">
                        <strong>
                          {token.name} <Badge>Ended</Badge>
                          {token.still_works && <Badge tone="warning">Still works for a few minutes</Badge>}
                        </strong>
                        <span>
                          {formatDate(token.ended_at ?? token.expires_at)}
                          {token.end_reason && `: ${token.end_reason}`}
                        </span>
                      </div>
                    </Card>
                  </li>
                ))}
              </ul>
            </SettingsSection>
          )}
        </>
      )}
      {made && <NewToken made={made} onClose={() => setMade(null)} />}
    </>
  );
}

function hasEnded(token: ApiToken): boolean {
  return token.ended_at !== null || (token.expires_at !== null && new Date(token.expires_at).getTime() <= Date.now());
}

/** What's in the way, with the page that fixes it. */
export function Obstacles({ items }: { items: MyHungerApi["obstacles"] }) {
  return (
    <Callout tone={items.some((item) => item.code === "closed") ? "neutral" : "info"} title="You can't ask for a token right now">
      <ul className="acc-reasons">
        {items.map((item) => (
          <li key={item.code}>
            {item.message} {item.code === "email" && <Link to="/profile#email">Email address</Link>}
            {item.code === "player" && <Link to="/minecraft">Link a player</Link>}
          </li>
        ))}
      </ul>
    </Callout>
  );
}

/** The labels of scopes, with those that aren't offered any more by their node. */
export function ScopeList({ nodes, catalogue }: { nodes: string[]; catalogue: HungerApiCatalogue }) {
  const known = new Map(catalogue.scopes.map((scope) => [scope.node, scope]));
  return (
    <ul className="acc-scopes">
      {nodes.map((node) => (
        <li key={node} title={known.get(node)?.description}>
          {known.get(node)?.label ?? node}
        </li>
      ))}
    </ul>
  );
}

function WaitingRequest({
  request,
  catalogue,
  busy,
  onCollect,
  onWithdraw,
}: {
  request: ApiRequest;
  catalogue: HungerApiCatalogue;
  busy: boolean;
  onCollect: () => void;
  onWithdraw: () => void;
}) {
  const ready = request.status === "approved";
  const granted = request.granted ?? request;
  const different =
    request.granted !== null &&
    (request.granted.days !== request.days || request.granted.tier !== request.tier || request.granted.scopes.join() !== request.scopes.join());
  return (
    <Card
      title={
        <span className="hn-cluster">
          {request.name}
          <Badge tone={STATUS[request.status].tone} dot>
            {STATUS[request.status].label}
          </Badge>
        </span>
      }
      description={
        ready
          ? `Your token is made when you collect it. Do that ${request.collect_until ? `by ${formatDate(request.collect_until)}` : "soon"}, somewhere you can save the secret.`
          : `Asked on ${formatDate(request.created_at)}. We'll tell you when someone has answered.`
      }
      footerAlign="between"
      footer={
        <>
          <Button size="sm" variant="ghost" disabled={busy} onClick={onWithdraw}>
            {ready ? "Don't need it" : "Withdraw"}
          </Button>
          {ready && (
            <Button size="sm" variant="primary" leadingIcon={<KeyRound />} loading={busy} onClick={onCollect}>
              Collect token
            </Button>
          )}
        </>
      }
    >
      <div className="hn-stack">
        {request.message && <blockquote className="acc-quote">{request.message}</blockquote>}
        {different && <p className="hn-hint">This isn&apos;t quite what you asked for.</p>}
        <DescriptionList
          items={[
            { term: "Can read", detail: <ScopeList nodes={granted.scopes} catalogue={catalogue} /> },
            { term: "Speed", detail: granted.tier ?? "—" },
            { term: "Lasts", detail: lifetimeLabel(granted.days) },
          ]}
        />
      </div>
    </Card>
  );
}

function TokenCard({
  token,
  catalogue,
  busy,
  run,
  onSecret,
}: {
  token: ApiToken;
  catalogue: HungerApiCatalogue;
  busy: boolean;
  run: (id: string, title: string, work: () => Promise<unknown>) => Promise<boolean>;
  onSecret: (made: CollectedApiToken) => void;
}) {
  const { client } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const [replacing, setReplacing] = useState(false);
  const usage = usageLabel(token);

  const replace = async (keep_hours: number) => {
    setReplacing(false);
    await run(token.id, "Couldn't replace the secret", async () => onSecret(await client.post<CollectedApiToken>(`${HUNGERAPI}/tokens/${token.id}/secret`, { keep_hours })));
  };
  const revoke = async () => {
    const ok = await confirm({
      title: `Revoke ${token.name}?`,
      description: "Programs that use it can't read the server any more. This can't be undone.",
      confirmLabel: "Revoke token",
      tone: "danger",
    });
    if (ok && (await run(token.id, "Couldn't revoke it", () => client.delete(`${HUNGERAPI}/tokens/${token.id}`)))) toast.success("Token revoked");
  };

  return (
    <Card
      title={token.name}
      description={token.expires_at ? `Works until ${formatDate(token.expires_at)}` : "Never expires"}
      footerAlign="between"
      footer={
        <>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void revoke()}>
            Revoke
          </Button>
          <Button size="sm" disabled={busy} onClick={() => setReplacing(true)}>
            Replace secret
          </Button>
        </>
      }
    >
      <DescriptionList
        items={[
          { term: "Token ID", detail: <CopyField label="token ID" value={token.token_id} /> },
          { term: "Can read", detail: <ScopeList nodes={token.scopes} catalogue={catalogue} /> },
          { term: "Speed", detail: token.tier ? `${token.tier}: ${limitLabel(token)}` : "—" },
          ...(usage
            ? [
                {
                  term: "Used",
                  detail: (
                    <>
                      {usage}
                      {token.last_used_at && `, last ${relativeTime(token.last_used_at)}`}
                      {token.limited > 0 && (
                        <>
                          . <a href={apiDocsUrl("handling-errors")}>How to stay under the limit</a>
                        </>
                      )}
                    </>
                  ),
                },
              ]
            : []),
          { term: "Made", detail: `${formatDate(token.created_at)}${token.rotated_at ? `, secret replaced on ${formatDate(token.rotated_at)}` : ""}` },
        ]}
      />
      {replacing && <ReplaceSecret token={token} onReplace={(hours) => void replace(hours)} onClose={() => setReplacing(false)} />}
    </Card>
  );
}

const KEEP_HOURS = 24;

function ReplaceSecret({ token, onReplace, onClose }: { token: ApiToken; onReplace: (keepHours: number) => void; onClose: () => void }) {
  const [keep, setKeep] = useState<"no" | "yes">("no");
  return (
    <Dialog
      open
      title="Replace the secret?"
      description={token.can_overlap ? "You get a new one now." : "The one you have stops working at once. Programs that use it fail until you give them the new one."}
      onOpenChange={(open) => !open && onClose()}
      onSubmit={() => onReplace(keep === "yes" ? KEEP_HOURS : 0)}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary">
            Replace secret
          </Button>
        </>
      }
    >
      {token.can_overlap && (
        <RadioCards
          aria-label="The old secret"
          value={keep}
          onValueChange={(value) => setKeep(value === "yes" ? "yes" : "no")}
          options={[
            { value: "no", label: "The old one stops at once", description: "If somebody else may have seen it. Programs fail until you give them the new one." },
            { value: "yes", label: "The old one works for another day", description: "Time to change it in your programs without stopping them." },
          ]}
        />
      )}
    </Dialog>
  );
}

function NewToken({ made, onClose }: { made: CollectedApiToken; onClose: () => void }) {
  const code = `from hungerbridge import BridgeClient

server = BridgeClient(
    "${made.api_url}",
    token_id="${made.token.token_id}",
    token_secret="${made.token_secret}",
)`;
  return (
    <Dialog
      open
      size="lg"
      dismissible={false}
      title="Save your token now"
      description="The secret is shown only this once. If you lose it, replace it here."
      footer={
        <Button variant="primary" onClick={onClose}>
          I&apos;ve saved it
        </Button>
      }
    >
      <div className="hn-stack">
        <DescriptionList
          items={[
            { term: "Token ID", detail: <CopyField label="token ID" value={made.token.token_id} /> },
            { term: "Secret", detail: <CopyField label="secret" value={made.token_secret} /> },
          ]}
        />
        <CodeBlock language="python" title="Python" code={code} />
        {made.old_secret_until && <p className="hn-hint">The old secret works until {formatDateTime(made.old_secret_until)}.</p>}
        <p className="hn-hint">
          It&apos;s a password: don&apos;t share a program with it inside, or put it on GitHub. <a href={apiDocsUrl("first-script")}>Your first script</a> shows what to do next.
        </p>
      </div>
    </Dialog>
  );
}
