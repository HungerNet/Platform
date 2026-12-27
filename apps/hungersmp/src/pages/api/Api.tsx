import { ApiClientError, fetchHungerApi, lifetimeLabel, limitLabel, settingsUrl, tryHungerApi } from "@hungernet/api-client";
import { useLoader } from "@hungernet/auth";
import type { AccessLevel, HungerApiCatalogue, HungerApiDemo } from "@hungernet/types";
import { Badge, Button, Callout, CodeBlock, Markdown, Skeleton, usePageTitle } from "@hungernet/ui";
import { ArrowRight, KeyRound } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { PageHero } from "../../components/PageHero";
import { PAGES } from "../../sitePages";
import { GUIDES } from "./guides";

const QUICK_START = `from hungerbridge import BridgeClient

server = BridgeClient(
    "https://api.hungersmp.com",
    token_id="the ID of your token",
    token_secret="its secret",
)

print(server.getPlayers())    # ['Alex', 'Steve']
print(server.getTPS("1m"))    # 20.0
print(server.getUptime())     # in milliseconds`;

/** What to call for each scope. */
const METHODS: Record<string, string> = {
  "server.ping": "getPing()",
  "server.meta": "getServerMeta()",
  "server.status": "getStatus()",
  "server.status.basic": "getStatus()",
  "server.stream": "streamLogs()",
  "players.list": "getPlayers()",
  "players.info": "getPlayerInfo(name)",
  "players.info.basic": "getPlayerInfo(name)",
  "players.whitelist.read": "getWhitelist()",
  "events.read": "streamEvents()",
  "events.chat": 'streamEvents(["player_chat"])',
  "events.audit": 'streamEvents(["command_executed"])',
  "world.tps": "getTPS()",
  "world.mspt": "getMSPT()",
  "world.time": "getWorldTimeInfo()",
  "world.weather": "getWorldWeather()",
  "world.chunks": "getLoadedChunks()",
  "world.entities": "getLoadedEntities()",
  "system.uptime": "getUptime()",
  "system.cpu": "getCPUStats()",
  "system.memory": "getMemoryStats()",
  "system.gc": "getGCStats()",
  "system.threads": "getThreadStats()",
  "system.network": "getNetworkStats()",
};

const LEVELS: Record<AccessLevel, string> = { off: "Not offered", auto: "Right away", review: "Reviewed", reason: "Reviewed, with a reason" };

const Level = ({ level }: { level: AccessLevel }) => <Badge tone={level === "auto" ? "success" : "neutral"}>{LEVELS[level]}</Badge>;

export function Api() {
  usePageTitle(PAGES["/api"].title);
  const offer = useLoader(["hungerapi"], fetchHungerApi);
  return (
    <>
      <PageHero
        eyebrow="HungerAPI"
        title="Build with the server."
        description="Read Hunger SMP from your own programs: who's online, how it's running, and what happens as it happens."
        actions={
          <Button asChild size="lg" variant="primary" leadingIcon={<KeyRound />}>
            <a href={settingsUrl("hungerapi")}>Get a token</a>
          </Button>
        }
      />
      <div className="hn-container smp-page">
        <section className="smp-api-start" aria-labelledby="start-title">
          <div>
            <h2 id="start-title">Quick start</h2>
            <ol>
              <li>
                <a href={settingsUrl("hungerapi")}>Ask for a token</a> with your HungerNet account, and choose what it may read.
              </li>
              <li>
                Install the Python package: <code>pip install hungerbridge</code>
              </li>
              <li>
                Put in your token, and run it. <Link to="/api/first-script">Your first script</Link> goes through it step by step.
              </li>
            </ol>
            <p className="hn-muted">It&apos;s free, and it only reads: nothing here can change the server.</p>
          </div>
          <CodeBlock language="python" code={QUICK_START} />
        </section>

        {offer.data && offer.data.demo.length > 0 && <TryIt offer={offer.data} />}

        <section className="hn-band" aria-labelledby="guides-title">
          <div className="hn-band-head">
            <span className="smp-label">Step by step</span>
            <h2 id="guides-title">Guides</h2>
            <p>Start with the first. After that, take what you need.</p>
          </div>
          <ol className="smp-guides">
            {GUIDES.map((guide, index) => (
              <li key={guide.path}>
                <Link to={guide.path}>
                  <span aria-hidden="true">{index + 1}</span>
                  <strong>{guide.title}</strong>
                  <span>{guide.summary}</span>
                </Link>
              </li>
            ))}
          </ol>
        </section>

        <section className="hn-band" aria-labelledby="offer-title">
          <div className="hn-band-head">
            <span className="smp-label">What you can have</span>
            <h2 id="offer-title">Scopes and limits</h2>
            <p>Some things you get right away. For others, someone from the team looks at your request first.</p>
          </div>
          {offer.data ? <Offer offer={offer.data} /> : offer.error ? <Callout tone="neutral">This can&apos;t be shown right now. You also see it when you ask for a token.</Callout> : <Skeleton height={320} />}
        </section>

        <div className="hn-cta">
          <div>
            <h2>Know what you want to build?</h2>
            <p>Ask for a token, and start with the first guide.</p>
          </div>
          <div className="hn-cluster">
            <Button asChild size="lg" variant="primary">
              <a href={settingsUrl("hungerapi")}>Get a token</a>
            </Button>
            <Button asChild size="lg" variant="ghost" trailingIcon={<ArrowRight />}>
              <Link to="/api/first-script">Your first script</Link>
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}

/** What the server says right now, before anyone has a token. */
function TryIt({ offer }: { offer: HungerApiCatalogue }) {
  const [node, setNode] = useState("");
  const [answer, setAnswer] = useState<HungerApiDemo | null>(null);
  const [error, setError] = useState("");
  const latest = useRef("");

  const ask = async (next: string) => {
    latest.current = next;
    setNode(next);
    setError("");
    setAnswer(null);
    try {
      const found = await tryHungerApi(next);
      if (latest.current === next) setAnswer(found);
    } catch (cause) {
      if (latest.current === next) setError(cause instanceof ApiClientError ? cause.message : "That didn't work. Try again in a moment.");
    }
  };

  return (
    <section className="hn-band" aria-labelledby="try-title">
      <div className="hn-band-head">
        <span className="smp-label">Try it</span>
        <h2 id="try-title">Ask the server now</h2>
        <p>Choose a question. The answer comes from Hunger SMP, and you don&apos;t need a token for these here.</p>
      </div>
      <div className="smp-api-try">
        <div className="hn-cluster" role="group" aria-label="Questions">
          {offer.demo.map((item) => (
            <Button key={item} size="sm" variant={item === node ? "primary" : undefined} aria-pressed={item === node} onClick={() => void ask(item)}>
              {offer.scopes.find((scope) => scope.node === item)?.label ?? item}
            </Button>
          ))}
        </div>
        {node && <CodeBlock language="python" code={`server.${METHODS[node]}`} />}
        <div aria-live="polite" className="hn-stack">
          {error ? (
            <Callout tone="danger">{error}</Callout>
          ) : answer ? (
            <>
              <CodeBlock language="json" title={`GET ${answer.path}`} code={JSON.stringify(answer.body, null, 2)} />
              <p className="hn-hint">Answered at {new Date(answer.asked_at).toLocaleTimeString("en-GB")}. For everyone&apos;s sake, the server is asked at most every ten seconds here.</p>
            </>
          ) : (
            node && <Skeleton height={160} />
          )}
        </div>
      </div>
    </section>
  );
}

function Offer({ offer }: { offer: HungerApiCatalogue }) {
  return (
    <div className="hn-stack">
      {!offer.open && <Callout tone="info">HungerAPI isn&apos;t taking requests right now. Tokens that people have keep working.</Callout>}
      {offer.intro && <Markdown text={offer.intro} />}
      <div className="hn-table-wrap">
        <table className="hn-table">
          <caption className="hn-visually-hidden">Scopes</caption>
          <thead>
            <tr>
              <th scope="col">Scope</th>
              <th scope="col">What it reads</th>
              <th scope="col">Method</th>
              <th scope="col">Granted</th>
            </tr>
          </thead>
          <tbody>
            {offer.scopes.map((scope) => (
              <tr key={scope.node}>
                <th scope="row">
                  {scope.label} <code className="hn-subtle">{scope.node}</code>
                </th>
                <td>{scope.description}</td>
                <td>{METHODS[scope.node] && <code>{METHODS[scope.node]}</code>}</td>
                <td>
                  <Level level={scope.level} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {offer.tiers.length > 0 && (
        <div className="smp-api-limits">
          <div>
            <h3>Requests</h3>
            <ul>
              {offer.tiers.map((tier) => (
                <li key={tier.id}>
                  <span>
                    <strong>{tier.name}</strong> {limitLabel(tier)}
                  </span>
                  <Level level={tier.level} />
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3>How long a token lasts</h3>
            <ul>
              {offer.lifetimes.map((item) => (
                <li key={item.days}>
                  <strong>{lifetimeLabel(item.days)}</strong>
                  <Level level={item.level} />
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      <p className="hn-muted">
        You can have up to {offer.max_tokens} {offer.max_tokens === 1 ? "token" : "tokens"} at a time
        {offer.require_linked_player && ". You need a player linked to your account"}
        {offer.min_account_days > 0 && `. Your account has to be ${lifetimeLabel(offer.min_account_days)} old`}.
      </p>
    </div>
  );
}
