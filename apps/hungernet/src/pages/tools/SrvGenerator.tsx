import { Breadcrumbs, Button, Callout, Card, CopyField, Field, Input, PageHeader, usePageTitle } from "@hungernet/ui";
import { RotateCcw } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { PAGES } from "../../sitePages";
import { Guide } from "./parts";

const DOMAIN = /^(?!-)[A-Za-z0-9-]{1,63}(?<!-)(\.(?!-)[A-Za-z0-9-]{1,63}(?<!-))+$/;
const HOST = /^[a-zA-Z0-9.-]+$/;

export function SrvGenerator() {
  usePageTitle(PAGES["/tools/srv-generator"].title);
  const [params, setParams] = useSearchParams();
  const [endDomain, setEndDomain] = useState(params.get("endDomain") ?? "");
  const [hostname, setHostname] = useState(params.get("hostname") ?? "");
  const [port, setPort] = useState(params.get("port") ?? "");
  const [showErrors, setShowErrors] = useState(false);

  const domain = endDomain.trim().replace(/\.$/, "").toLowerCase();
  const validEndDomain = DOMAIN.test(domain) && domain.split(".").length >= 3;
  const validHost = HOST.test(hostname.trim());
  const validPort = /^\d+$/.test(port) && Number(port) > 0 && Number(port) <= 65535;
  const ready = validEndDomain && validHost && validPort;
  const generated = Boolean(params.get("endDomain") && params.get("hostname") && params.get("port")) && ready;

  const labels = domain.split(".");
  // The record lives in the zone of the last two labels (e.g. example.com); the rest is the name.
  const rootDomain = labels.slice(-2).join(".");
  const sub = labels.slice(0, -2).join(".");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready) {
      setShowErrors(true);
      return;
    }
    setParams({ endDomain: domain, hostname: hostname.trim(), port }, { replace: true });
  };

  const reset = () => {
    setParams({}, { replace: true });
    setEndDomain("");
    setHostname("");
    setPort("");
    setShowErrors(false);
  };

  return (
    <div className="hn-container hn-container--narrow hub-page">
      <Breadcrumbs items={[{ label: "Tools", to: "/tools" }, { label: "SRV record" }]} />
      <div style={{ height: "var(--space-4)" }} />
      <PageHeader title="Minecraft SRV record" description="Let players join with a domain like play.example.com, without typing a port." />
      {!generated ? (
        <Card>
          <form className="hn-stack" style={{ gap: "var(--space-4)" }} onSubmit={submit} noValidate>
            <Field label="Address players type" hint="A subdomain of a domain you manage, e.g. play.example.com" error={showErrors && !validEndDomain ? "Enter a subdomain such as play.example.com" : undefined}>
              <Input value={endDomain} placeholder="play.example.com" autoComplete="off" spellCheck={false} onChange={(e) => setEndDomain(e.target.value)} />
            </Field>
            <Field label="Server host" hint="Your host's address or IP, without the port." error={showErrors && !validHost ? "Letters, numbers, dots and hyphens only" : undefined}>
              <Input value={hostname} placeholder="node1.host.net" autoComplete="off" spellCheck={false} onChange={(e) => setHostname(e.target.value)} />
            </Field>
            <Field label="Port" error={showErrors && !validPort ? "Port must be 1–65535" : undefined}>
              <Input value={port} placeholder="25565" inputMode="numeric" onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))} />
            </Field>
            <div>
              <Button type="submit" variant="primary">
                Generate record
              </Button>
            </div>
          </form>
        </Card>
      ) : (
        <div className="hn-stack" style={{ gap: "var(--space-5)" }}>
          <Card title="1. Add this DNS record" description={<>In your DNS provider (for example Cloudflare), open the zone for <strong>{rootDomain}</strong> and add:</>}>
            <div className="hub-copy-grid">
              <CopyField label="Type" value="SRV" />
              <CopyField label="Name" value={`_minecraft._tcp.${sub}`} />
              <CopyField label="Priority" value="0" />
              <CopyField label="Weight" value="0" />
              <CopyField label="Port" value={port} />
              <CopyField label="Target" value={hostname.trim()} />
              <CopyField label="TTL" value="Auto" />
            </div>
            <p className="hn-hint">Some providers ask for service “_minecraft”, protocol “TCP” and name “{sub}” as separate fields.</p>
          </Card>
          <Card title="2. Check it">
            <p className="hn-muted">
              Changes usually appear within minutes. Check the record with a server status site or by running{" "}
              <code className="hn-kbd">nslookup -type=SRV _minecraft._tcp.{domain}</code>.
            </p>
          </Card>
          <Callout tone="success" title="3. Done">
            Players can join with <strong>{domain}</strong> and no port.
          </Callout>
          <div>
            <Button variant="ghost" leadingIcon={<RotateCcw />} onClick={reset}>
              Start over
            </Button>
          </div>
        </div>
      )}
      <Guide
        title="How a Minecraft SRV record works"
        questions={[
          {
            question: "Do I need an SRV record?",
            answer: "Only if your server isn't on port 25565. On that port, an A record (or a CNAME record) for the subdomain is enough, because the game tries 25565 by itself.",
          },
          {
            question: "Does it work on Bedrock Edition?",
            answer: "No. Bedrock Edition ignores SRV records, so those players enter the address and the port separately.",
          },
          {
            question: "Can the target be an IP address?",
            answer: "No, DNS wants a name there. If you only have an IP address, first add an A record such as node.example.com that points to it, and use that name as the server host.",
          },
          {
            question: "Which proxy setting do I need in Cloudflare?",
            answer: "The name the record points to has to be set to DNS only (the grey cloud). Cloudflare's normal proxy passes on websites, not Minecraft.",
          },
          {
            question: "Why doesn't my SRV record work?",
            answer: (
              <>
                Check that the name starts with <code>_minecraft._tcp</code> and that your provider didn&apos;t add the domain twice. A new record can also take a while to
                show up. The <Link to="/tools/server-status">server status checker</Link> says whether it finds one.
              </>
            ),
          },
        ]}
      >
        <p>
          An SRV record tells Minecraft: Java Edition which host and port belong to a name. Players type <strong>play.example.com</strong>, the game looks up{" "}
          <code>_minecraft._tcp.play.example.com</code>, and it connects to the host and port in the record.
        </p>
        <ol>
          <li>Enter the address that players should type, and the host and port that your server has now.</li>
          <li>Add the record in the DNS settings of the company that manages your domain.</li>
          <li>Wait a few minutes, then join with the new address.</li>
        </ol>
      </Guide>
    </div>
  );
}
