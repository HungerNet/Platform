import { Button, SearchInput, Skeleton, usePageTitle } from "@hungernet/ui";
import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { RecentMilestones } from "../components/Milestones";
import { PageHero } from "../components/PageHero";
import { PlayerCounts } from "../components/PlayerCounts";
import { PlayerName, ProfileLink } from "../components/PlayerRow";
import { TopPlayers } from "../components/TopPlayers";
import { playerPath, usePlayerSearch } from "../stats";

export function Players() {
  usePageTitle("Players", "Hunger SMP");
  return (
    <>
      <PageHero eyebrow="Players" title="Who's playing." description="Look up a player, and see how busy the server is." actions={<PlayerSearch />} />
      <div className="hn-container smp-page smp-stack">
        <PlayerCounts />
        <section aria-labelledby="top-title">
          <div className="smp-section-head">
            <h2 id="top-title">Most time played</h2>
            <Button asChild variant="ghost" size="sm" trailingIcon={<ArrowRight />}>
              <Link to="/leaderboards">All leaderboards</Link>
            </Button>
          </div>
          <TopPlayers board="playtime" />
        </section>
        <RecentMilestones />
      </div>
    </>
  );
}

function PlayerSearch() {
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const found = usePlayerSearch(name);
  const results = name ? found.data : undefined;

  // Wait for a pause in the typing.
  useEffect(() => {
    const timer = window.setTimeout(() => setName(text.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [text]);

  return (
    <form
      className="smp-search"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        const first = results?.find((player) => player.name.toLowerCase() === text.trim().toLowerCase()) ?? (name === text.trim() ? results?.[0] : undefined);
        if (first ?? text.trim()) navigate(playerPath(first?.name ?? text.trim()));
      }}
    >
      <SearchInput size="lg" aria-label="Find a player" placeholder="Find a player" value={text} maxLength={32} autoComplete="off" spellCheck={false} onChange={(event) => setText(event.target.value)} />
      <div className="smp-search-results" aria-live="polite">
        {!name ? null : results === undefined ? (
          found.error ? (
            <p>Couldn&apos;t search right now.</p>
          ) : (
            <Skeleton height={40} />
          )
        ) : results.length === 0 ? (
          <p>No player starts with “{name}”.</p>
        ) : (
          <ul>
            {results.map((player) => (
              <li key={player.uuid}>
                <PlayerName player={player} size={28} />
                <ProfileLink player={player} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </form>
  );
}
