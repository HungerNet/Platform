import { useApiQuery, useAuth, useRefresh, useSudo } from "@hungernet/auth";
import { Button, Callout, Card, Field, Input, Select, Textarea, useConfirm } from "@hungernet/ui";
import { Eye, Send } from "lucide-react";
import { useState, type CSSProperties, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { failure } from "../../lib";
import { PreviewFrame } from "./PreviewFrame";
import { EMAIL_PATH, type EmailOverview, type EmailPreview, type Sender } from "./types";

const MAX_RECIPIENTS = 50;

interface ComposeResult {
  to: string;
  queued: boolean;
  problem: string | null;
}

/** Usernames and addresses separated by commas, spaces or new lines, without repeats. */
export function parseRecipients(text: string): string[] {
  const seen = new Map<string, string>();
  for (const entry of text.split(/[\s,;]+/)) if (entry) seen.set(entry.toLowerCase().replace(/^@/, ""), entry);
  return [...seen.values()];
}

export function ComposeTab({ overview }: { overview: EmailOverview }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const confirm = useConfirm();
  const refresh = useRefresh();
  const [params] = useSearchParams();
  const senders = useApiQuery<Sender[]>(`${EMAIL_PATH}/senders`);
  const [to, setTo] = useState(params.get("to") ?? "");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sender, setSender] = useState("auto");
  const [app, setApp] = useState("none");
  const [preview, setPreview] = useState<EmailPreview | null>(null);
  const [results, setResults] = useState<ComposeResult[] | null>(null);
  const [busy, setBusy] = useState<"preview" | "send" | null>(null);
  const [error, setError] = useState("");

  const recipients = parseRecipients(to);
  const tooMany = recipients.length > MAX_RECIPIENTS;
  const written = Boolean(subject.trim() && body.trim());
  const payload = {
    to: recipients.length ? recipients : ["preview"],
    subject,
    body,
    sender_id: sender === "auto" ? null : sender,
    app_id: app === "none" ? null : app,
  };
  /** Editing makes an earlier preview or result out of date. */
  const edit = (change: () => void) => {
    change();
    setPreview(null);
    setResults(null);
  };

  async function showPreview() {
    setBusy("preview");
    setError("");
    try {
      setPreview(await client.post<EmailPreview>(`${EMAIL_PATH}/compose/preview`, payload));
    } catch (cause) {
      setError(failure(cause, "Couldn't make a preview.") ?? "");
    } finally {
      setBusy(null);
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!recipients.length || tooMany || !written) return;
    const people = recipients.length === 1 ? recipients[0] : `${recipients.length} people`;
    const ok = await confirm({
      title: `Send this to ${people}?`,
      description: "Email can't be taken back. Each person gets their own copy and can't see the others.",
      confirmLabel: "Send",
    });
    if (!ok) return;
    setBusy("send");
    setError("");
    try {
      const sent = await withSudo(
        () => client.post<ComposeResult[]>(`${EMAIL_PATH}/compose`, payload),
        "Writing to people as the platform is a sensitive action.",
      );
      setResults(sent);
      // Keep the ones that weren't sent, so a typo can be fixed without sending twice.
      setTo(sent.filter((result) => !result.queued).map((result) => result.to).join(", "));
      void refresh(EMAIL_PATH);
    } catch (cause) {
      const message = failure(cause, "Couldn't send this message.");
      if (message) setError(message);
    } finally {
      setBusy(null);
    }
  }

  const queued = results?.filter((result) => result.queued).length ?? 0;
  const problems = results?.filter((result) => !result.queued) ?? [];

  return (
    <div className="admin-two-col">
      <Card title="Write to people" description="For support and announcements to a few people. Your display name is shown as the author.">
        <form className="hn-stack" onSubmit={(event) => void send(event)}>
          <Field
            label="To"
            hint={recipients.length > 1 ? `${recipients.length} people` : "Usernames or email addresses, separated by commas. Up to 50."}
            error={tooMany ? `That's ${recipients.length} people; the limit is ${MAX_RECIPIENTS}.` : undefined}
          >
            <Textarea rows={2} value={to} onChange={(e) => edit(() => setTo(e.target.value))} />
          </Field>
          <Field label="Subject">
            <Input maxLength={200} value={subject} onChange={(e) => edit(() => setSubject(e.target.value))} />
          </Field>
          <Field label="Message" hint="Leave an empty line between paragraphs. **Two stars** around words make them bold.">
            <Textarea rows={10} maxLength={20000} value={body} onChange={(e) => edit(() => setBody(e.target.value))} />
          </Field>
          <div className="hn-grid" style={{ "--grid-min": "12rem" } as CSSProperties}>
            <Field label="From">
              <Select
                value={sender}
                onValueChange={setSender}
                options={[
                  { value: "auto", label: "Best match" },
                  ...(senders.data ?? []).filter((row) => row.enabled).map((row) => ({ value: row.id, label: row.address })),
                ]}
              />
            </Field>
            <Field label="Branding">
              <Select
                value={app}
                onValueChange={(value) => edit(() => setApp(value))}
                options={[{ value: "none", label: "HungerNet" }, ...Object.entries(overview.apps).map(([value, label]) => ({ value, label }))]}
              />
            </Field>
          </div>
          {!overview.available && <Callout tone="warning">Email isn't going out yet. {overview.problem}</Callout>}
          {error && <Callout tone="danger">{error}</Callout>}
          {queued > 0 && (
            <Callout tone="success">
              On the way to {queued === 1 ? "1 person" : `${queued} people`}. <Link to="/email/outbox">Follow it in the outbox.</Link>
            </Callout>
          )}
          {problems.length > 0 && (
            <Callout tone="warning" title="Not sent to">
              <ul className="admin-plain-list">
                {problems.map((result) => (
                  <li key={result.to}>
                    <strong>{result.to}</strong>: {result.problem}
                  </li>
                ))}
              </ul>
            </Callout>
          )}
          <div className="hn-cluster" style={{ justifyContent: "flex-end" }}>
            <Button leadingIcon={<Eye />} loading={busy === "preview"} disabled={!written || busy === "send"} onClick={() => void showPreview()}>
              Preview
            </Button>
            <Button
              type="submit"
              variant="primary"
              leadingIcon={<Send />}
              loading={busy === "send"}
              disabled={!written || !recipients.length || tooMany || !overview.available || busy === "preview"}
            >
              Send
            </Button>
          </div>
        </form>
      </Card>
      {preview && <PreviewFrame preview={preview} />}
    </div>
  );
}
