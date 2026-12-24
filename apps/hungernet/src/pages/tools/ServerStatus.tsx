import { useLoader } from "@hungernet/auth";
import { Badge, Button, Callout, Card, ErrorState, Field, Input, relativeTime, SegmentedControl, Skeleton } from "@hungernet/ui";
import { Palette, RefreshCw, Search } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { checkServer, cleanAddress, type Edition, type ServerReport } from "./lib/serverStatus";
import { splitLines } from "./lib/text";
import { Guide, ServerListEntry, ToolPage } from "./parts";

export function ServerStatus() {
  const [params, setParams] = useSearchParams();
  const address = cleanAddress(params.get("address") ?? "");
  const edition: Edition = params.get("edition") === "bedrock" ? "bedrock" : "java";
  const [typed, setTyped] = useState(params.get("address") ?? "");
  const [error, setError] = useState("");
  const report = useLoader(["server-status", edition, address], (signal) => checkServer(address!, edition, signal), { enabled: address !== null });

  const open = (nextAddress: string, nextEdition: Edition) =>
    setParams(nextEdition === "bedrock" ? { address: nextAddress, edition: nextEdition } : { address: nextAddress }, { replace: true });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next = cleanAddress(typed);
    if (!next) return setError("Enter an address such as play.example.com or 203.0.113.7:25565");
    setError("");
    setTyped(next);
    if (next === address) void report.reload();
    else open(next, edition);
  };

  return (
    <ToolPage path="/tools/server-status" title="Server status checker" crumb="Server status" description="Is a Minecraft server up, who is on it, and does its address work from the outside?">
      <Card>
        <form className="hn-stack" onSubmit={submit} noValidate>
          <Field label="Server address" error={error || undefined} hint="mcsrvstat.us does the checking, so it sees the address you enter.">
            <Input value={typed} size="lg" placeholder="play.example.com" autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(event) => setTyped(event.target.value)} />
          </Field>
          <div className="hn-cluster" style={{ justifyContent: "space-between" }}>
            <SegmentedControl<Edition>
              aria-label="Edition"
              value={edition}
              onValueChange={(next) => {
                const current = address ?? cleanAddress(typed);
                if (current) open(current, next);
                else setParams(next === "bedrock" ? { edition: next } : {}, { replace: true });
              }}
              options={[
                { value: "java", label: "Java" },
                { value: "bedrock", label: "Bedrock" },
              ]}
            />
            <Button type="submit" variant="primary" leadingIcon={<Search />} loading={report.loading && address !== null}>
              Check
            </Button>
          </div>
        </form>
      </Card>
      <div aria-live="polite">
        {address === null ? null : report.error ? (
          <ErrorState bordered error={report.error} title="Couldn't check the server" onRetry={() => void report.reload()} />
        ) : !report.data ? (
          <Skeleton height={180} />
        ) : (
          <Report address={address} edition={edition} report={report.data} onAgain={() => void report.reload()} />
        )}
      </div>
      <Guide
        title="How to check a Minecraft server"
        questions={[
          {
            question: "Why does my server look offline when I can join it?",
            answer: (
              <>
                You may be joining over your own network, which works without an open port. From outside, the server&apos;s port has to be open in the firewall and
                forwarded in the router. Setting <code>enable-status=false</code> in server.properties also hides a running server.
              </>
            ),
          },
          {
            question: "Which port does a Minecraft server use?",
            answer: "Java Edition uses TCP port 25565 and Bedrock Edition UDP port 19132, unless the server is set to another one. Add another port to the address after a colon, such as play.example.com:25570.",
          },
          {
            question: "Why aren't all players listed?",
            answer: "A server sends only some of the names when many people are on, and it can hide them completely. The number of players is still right.",
          },
          {
            question: "Why is the result a little old?",
            answer: "The checking service keeps an answer for a short time, so that servers aren't asked too often. The result says when it was made.",
          },
        ]}
      >
        <p>Enter the address that players type and choose Java or Bedrock. The check comes from the internet and not from your computer, so it shows what everybody else sees:</p>
        <ul>
          <li>whether the server answers, its version and its message in the server list</li>
          <li>how many people are playing, and who, if the server says so</li>
          <li>which IP address and port the name leads to, and whether it has an SRV record</li>
        </ul>
        <p>
          To let players join without typing a port, use the <Link to="/tools/srv-generator">SRV record generator</Link>.
        </p>
      </Guide>
    </ToolPage>
  );
}

function Report({ address, edition, report, onAgain }: { address: string; edition: Edition; report: ServerReport; onAgain: () => void }) {
  const port = report.port ?? (edition === "bedrock" ? 19132 : 25565);
  const details: Array<[string, string]> = [];
  if (report.version) details.push(["Version", report.version]);
  if (report.software) details.push(["Software", report.software]);
  if (report.ip) details.push(["Leads to", `${report.ip}:${port}`]);
  if (edition === "java") details.push(["SRV record", report.srv ? "Yes: no port needed" : "No"]);

  return (
    <Card
      title={
        <span className="hn-cluster">
          <span style={{ overflowWrap: "anywhere" }}>{address}</span>
          <Badge tone={report.online ? "success" : report.unclear ? "warning" : "danger"}>{report.online ? "Online" : report.unclear ? "Unclear" : "Offline"}</Badge>
        </span>
      }
      description={report.checkedAt ? `Checked ${relativeTime(new Date(report.checkedAt).toISOString())}` : undefined}
      action={
        <Button size="sm" variant="ghost" leadingIcon={<RefreshCw />} onClick={onAgain}>
          Check again
        </Button>
      }
    >
      <div className="hn-stack">
        {report.blocked && (
          <Callout tone="danger" title="Blocked by Mojang">
            This address is on Mojang&apos;s list of servers that break its rules. Players can&apos;t join through it.
          </Callout>
        )}
        {report.online ? (
          <>
            <ServerListEntry name={address} lines={splitLines(report.motd.join("\n"))} players={report.players} icon={report.icon} />
            {report.players && report.players.names.length > 0 && (
              <p className="hn-muted" style={{ margin: 0 }}>
                Playing now: {report.players.names.join(", ")}
                {report.players.online > report.players.names.length && ` and ${report.players.online - report.players.names.length} more`}
              </p>
            )}
          </>
        ) : report.unclear ? (
          <p style={{ margin: 0 }}>
            A server answered at this address, but mcsrvstat.us couldn&apos;t read what it said, so it may well be running. Try joining it from the game.
          </p>
        ) : (
          <div className="hn-prose">
            <p>Nothing answered at this address. If it&apos;s your server:</p>
            <ul>
              <li>Check that it&apos;s running, and that it has finished starting.</li>
              <li>
                {report.ip ? (
                  <>
                    The address leads to {report.ip}, port {port}. Check that both are your server&apos;s.
                  </>
                ) : (
                  <>The address doesn&apos;t lead anywhere. Check its DNS records.</>
                )}{" "}
                {edition === "java" && !report.srv && (
                  <>
                    Not on port 25565? Add the port, or make an <Link to={`/tools/srv-generator?endDomain=${encodeURIComponent(address.replace(/:.*/, ""))}`}>SRV record</Link>.
                  </>
                )}
              </li>
              <li>
                Open the port in your firewall and router ({edition === "bedrock" ? "UDP" : "TCP"} {port}).
              </li>
              <li>
                <code>enable-status=false</code> in server.properties makes a running server look offline.
              </li>
            </ul>
          </div>
        )}
        {details.length > 0 && (
          <dl className="hn-dl">
            {details.map(([label, value]) => (
              <div key={label} style={{ display: "contents" }}>
                <dt>{label}</dt>
                <dd style={{ overflowWrap: "anywhere" }}>{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {report.online && report.motd.length > 0 && (
          <div>
            <Button asChild size="sm" variant="ghost" leadingIcon={<Palette />}>
              <Link to={`/tools/motd?text=${encodeURIComponent(report.motd.join("\n"))}`}>Open this message in the MOTD editor</Link>
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
