import { fetchMinecraftServer, playerUrl } from "@hungernet/api-client";
import { useApiQuery, useAuth, useLoader } from "@hungernet/auth";
import type { LinkedPlayer } from "@hungernet/types";
import {
  Button,
  Callout,
  Card,
  CopyField,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  PlayerHead,
  SettingsSection,
  Skeleton,
  ToggleRow,
  usePageTitle,
  useConfirm,
  useToast,
} from "@hungernet/ui";
import { Gamepad2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { failure, formatDate } from "../lib";
import { formatLinkCode, keepLinkCode, takeLinkCode } from "../linkCode";

const SERVER_ADDRESS = "mc.hungersmp.com";

interface Preview {
  uuid: string;
  name: string;
  skin: string | null;
  server: string;
  /** It's linked to another account now, which would lose it. */
  moves: boolean;
}

/** Link the players you play as. `/link` in the game opens this page with the code filled in. */
export function MinecraftPage() {
  usePageTitle("Minecraft", "HungerNet Account");
  const players = useApiQuery<LinkedPlayer[]>("/users/me/minecraft");
  return (
    <>
      <PageHeader
        title="Minecraft"
        description="Link your player on Hunger SMP to show it on your profile and choose what others see of your statistics."
      />
      <LinkSection onLinked={players.reload} first={players.data?.length === 0} />
      <SettingsSection title="Your players" description="What's public about each one.">
        {players.error ? (
          <ErrorState bordered error={players.error} onRetry={() => void players.reload()} />
        ) : !players.data ? (
          <Skeleton height={120} />
        ) : players.data.length === 0 ? (
          <EmptyState bordered icon={<Gamepad2 />} title="No players linked yet" />
        ) : (
          <>
            {players.data.map((player) => (
              <PlayerCard key={player.uuid} player={player} onChange={players.setData} />
            ))}
            <DiscordRole />
          </>
        )}
      </SettingsSection>
    </>
  );
}

/** With a linked player and Discord connected, HungerNet Bot gives a role. Says what's missing. */
function DiscordRole() {
  const server = useLoader(["mc-server"], (signal) => fetchMinecraftServer("hungersmp", signal));
  const identities = useApiQuery<Array<{ provider: string }>>("/users/me/identities");
  if (!server.data?.discord_role || !identities.data) return null;
  if (identities.data.some((identity) => identity.provider === "discord")) {
    return <p className="hn-subtle">In the Hunger SMP Discord, you get the role for linked players within a few minutes.</p>;
  }
  return (
    <Callout tone="info" title="Get the role for linked players on Discord">
      <Link to="/security">Connect Discord</Link> to your account, and HungerNet Bot gives you the role in the Hunger SMP Discord.
    </Callout>
  );
}

function LinkSection({ onLinked, first }: { onLinked: () => Promise<void>; first: boolean }) {
  const { client } = useAuth();
  const toast = useToast();
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [show, setShow] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const checked = useRef("");

  const check = useCallback(
    async (value: string) => {
      const next = formatLinkCode(value);
      setCode(next);
      setError("");
      if (next.length !== 9 || checked.current === next) return;
      checked.current = next;
      setBusy(true);
      try {
        setPreview(await client.post<Preview>("/users/me/minecraft/check", { code: next }));
      } catch (cause) {
        setPreview(null);
        setError(failure(cause, "The code couldn't be checked. Try again.") ?? "");
      } finally {
        setBusy(false);
        checked.current = "";
      }
    },
    [client],
  );

  useEffect(() => {
    const fromGame = () => {
      const kept = takeLinkCode();
      if (kept) void check(kept);
    };
    fromGame();
    // Another /link from the game may land in this tab.
    const onHash = () => keepLinkCode() && fromGame();
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [check]);

  function reset() {
    setPreview(null);
    setCode("");
    setError("");
  }

  async function link(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const player = await client.post<LinkedPlayer>("/users/me/minecraft", { code, show_on_profile: show });
      reset();
      toast.success(`${player.name} is linked`, "The game tells you too, if you're still on the server.");
      await onLinked();
    } catch (cause) {
      setError(failure(cause, "The player couldn't be linked. Try again.") ?? "");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsSection
      title={first ? "Link your player" : "Link another player"}
      description="The code proves the player is yours. It works for ten minutes."
    >
      {preview ? (
        <form className="hn-stack" onSubmit={link}>
          <div className="account-row">
            <PlayerHead name={preview.name} skin={preview.skin} size={48} />
            <div className="account-row-text">
              <strong>{preview.name}</strong>
              <span>on {preview.server}</span>
            </div>
          </div>
          {preview.moves && (
            <Callout tone="warning" title="This player is linked to another HungerNet account">
              Linking it here takes it off that account.
            </Callout>
          )}
          <ToggleRow label="Show it on my HungerNet profile" checked={show} disabled={busy} onCheckedChange={setShow} />
          {error && <Callout tone="danger">{error}</Callout>}
          <div className="hn-cluster" style={{ justifyContent: "flex-end" }}>
            <Button disabled={busy} onClick={reset}>
              That&apos;s not me
            </Button>
            <Button type="submit" variant="primary" loading={busy}>
              Link {preview.name}
            </Button>
          </div>
        </form>
      ) : (
        <>
          <ol className="account-steps">
            <li>
              <span>Join Hunger SMP in Minecraft</span>
              <CopyField label="server address" value={SERVER_ADDRESS} />
            </li>
            <li>
              <span>
                Type <code>/link</code> in chat, then click the message, or enter the code it shows here
              </span>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void check(code);
                }}
              >
                <Field label="Code from the game" hideLabel error={error || undefined}>
                  <Input
                    mono
                    className="account-link-code"
                    placeholder="XXXX-XXXX"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    maxLength={12}
                    disabled={busy}
                    value={code}
                    onChange={(event) => void check(event.target.value)}
                  />
                </Field>
              </form>
            </li>
          </ol>
        </>
      )}
    </SettingsSection>
  );
}

function PlayerCard({
  player,
  onChange,
}: {
  player: LinkedPlayer;
  onChange: (next: (current: LinkedPlayer[] | undefined) => LinkedPlayer[] | undefined) => void;
}) {
  const { client } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const replace = (next: LinkedPlayer) =>
    onChange((current) => current?.map((item) => (item.uuid === next.uuid ? next : item)));

  /** Whether it was saved; a failure has been shown already. */
  async function save(change: Partial<Pick<LinkedPlayer, "hidden" | "show_on_profile">>): Promise<boolean> {
    setBusy(true);
    replace({ ...player, ...change });
    try {
      replace(await client.patch<LinkedPlayer>(`/users/me/minecraft/${player.uuid}`, change));
      return true;
    } catch (cause) {
      replace(player);
      toast.error("Couldn't save that", failure(cause, "Please try again.") ?? undefined);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function setStatistics(shown: boolean) {
    if (shown) {
      if (await save({ hidden: false })) {
        toast.success("Statistics are on again", `They come back the next time ${player.name} plays.`);
      }
      return;
    }
    await confirm({
      title: `Hide ${player.name}'s statistics?`,
      description:
        "HungerNet deletes them, and the player leaves the leaderboards and gets no page on hungersmp.com. Programs that read the server with HungerAPI no longer see them by name. In the game nothing changes, and you can turn this on again.",
      confirmLabel: "Hide",
      onConfirm: async () => void (await save({ hidden: true })),
    });
  }

  async function unlink() {
    const done = await confirm({
      title: `Unlink ${player.name}?`,
      description: "It's taken off your profile. Whether its statistics are public stays as it is.",
      confirmLabel: "Unlink",
      tone: "danger",
      onConfirm: () => client.delete(`/users/me/minecraft/${player.uuid}`),
    });
    if (done) {
      onChange((current) => current?.filter((item) => item.uuid !== player.uuid));
      toast.success(`${player.name} is unlinked`);
    }
  }

  const page = playerUrl(player.name);
  return (
    <Card>
      <div className="hn-stack">
        <div className="account-row">
          <PlayerHead name={player.name} skin={player.skin} size={40} />
          <div className="account-row-text">
            <strong>
              {player.hidden ? (
                player.name
              ) : (
                <a className="account-row-link" href={page}>
                  {player.name}
                </a>
              )}
            </strong>
            <span>
              {player.edition === "bedrock" ? "Bedrock" : "Java"} Edition · linked {formatDate(player.linked_at)}
            </span>
          </div>
          <Button variant="ghost" disabled={busy} onClick={() => void unlink()}>
            Unlink
          </Button>
        </div>
        <ToggleRow
          control="switch"
          label="Show on my profile"
          description="Your HungerNet profile and the player's page link to each other."
          checked={player.show_on_profile}
          disabled={busy}
          onCheckedChange={(show_on_profile) => void save({ show_on_profile })}
        />
        <ToggleRow
          control="switch"
          label="Public statistics"
          description="On the Hunger SMP leaderboards, with a page of its own, and by name in HungerAPI."
          checked={!player.hidden}
          disabled={busy}
          onCheckedChange={(shown) => void setStatistics(shown)}
        />
      </div>
    </Card>
  );
}
