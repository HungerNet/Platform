import { Badge, ErrorState, prettyId, relativeTime, SegmentedControl, Skeleton, usePageTitle } from "@hungernet/ui";
import type { FafAbility, FafChampionStats, FafCreatures, FafDrops, FafItem, FafStateId, FafTimings, FafWeapon, FeastAndFamine as Data } from "@hungernet/types";
import { useState, type ReactNode } from "react";
import { PageHero } from "../components/PageHero";
import { stateName, WorldNow } from "../components/WorldNow";
import { abilityName, abilityText, amount, between, dropsIn, duration, itemName, itemNotes, percent, shares, STATES, times, TRAITS, weaponRules } from "../feastAndFamine";
import defaults from "../feastAndFamineDefaults.json";
import { PAGES } from "../sitePages";
import { useFeastAndFamine } from "../stats";

/** What the mod reports with the settings it ships with. */
const DEFAULTS = defaults as unknown as Data;

/** With the settings of the server, live. */
export function FeastAndFamine() {
  usePageTitle(PAGES["/feast-and-famine"].title);
  return <Page {...useFeastAndFamine()} />;
}

/** The same page with the mod's defaults. It asks no server. */
export function FeastAndFamineDev() {
  usePageTitle(PAGES["/feast-and-famine/dev"].title);
  return <Page data={DEFAULTS} isDefault />;
}

interface PageProps {
  data: Data | undefined;
  error?: ReturnType<typeof useFeastAndFamine>["error"];
  reload?: () => unknown;
  isDefault?: boolean;
}

function Page({ data, error, reload, isDefault }: PageProps) {
  const name = (id: FafStateId) => stateName(data, id);
  const missing = data && !data.timings && !data.drops && !data.creatures;

  return (
    <>
      <PageHero
        eyebrow="Our own mod"
        title={isDefault ? "Feast & Famine (Dev)" : "Feast & Famine"}
        description="The whole server shares one living world. It drifts between good harvests, famine and Blight, and everyone feels it."
        actions={(data?.world || !data) && !error ? <WorldNow data={data} /> : undefined}
      />
      <div className="hn-container smp-page smp-stack">
        <section aria-labelledby="states-title">
          <div className="smp-section-head">
            <h2 id="states-title">Six states of the world</h2>
          </div>
          <p className="smp-intro">
            Every so often the world decides whether to stay as it is or to change. The longer a state lasts, the likelier a change. You're warned before it
            happens, but nobody is told what comes next.
          </p>
          <ul className="smp-states">
            {STATES.map((state) => (
              <li key={state.id} data-state={state.id} data-now={data?.world?.state === state.id || undefined}>
                <h3>
                  {name(state.id)}
                  {data?.world?.state === state.id && <Badge tone="success">Now</Badge>}
                </h3>
                <p>{state.description}</p>
                <p className="smp-states-next">Leads to {state.next.map(name).join(" or ")}</p>
              </li>
            ))}
          </ul>
        </section>

        {error && !data ? (
          <ErrorState error={error} onRetry={() => void reload?.()} title="Couldn't load the server's settings" />
        ) : !data ? (
          <div className="smp-stack" aria-busy="true">
            <Skeleton height={320} />
            <Skeleton height={320} />
          </div>
        ) : missing ? (
          <p className="smp-panel">The server isn't sharing its numbers at the moment.</p>
        ) : (
          <>
            {data.timings && <Timings timings={data.timings} name={name} />}
            {data.creatures?.blighted && <Blighted blighted={data.creatures.blighted} />}
            <Scourges creatures={data.creatures} drops={data.drops} name={name} />
            {data.drops && <Drops drops={data.drops} now={data.world?.state} name={name} />}
            <Source data={data} isDefault={isDefault} />
          </>
        )}

        <div className="hn-cta">
          <div>
            <h2>No client mod needed</h2>
            <p>
              Feast &amp; Famine runs on the server. In the game, <code>/faf state</code> shows how the world is doing, and <code>/faf bounties</code> your
              bounties.
            </p>
          </div>
        </div>
      </div>
    </>
  );
}

type Name = (id: FafStateId) => string;

/** Where the numbers come from, and how old they are. */
function Source({ data, isDefault }: { data: Data; isDefault?: boolean }) {
  return (
    <p className="smp-note">
      {isDefault
        ? "These are the mod's default settings. Hunger SMP may use others."
        : data.live
          ? "These are the settings the server is using right now. They change here when they change there."
          : `The server last reported ${relativeTime(data.reported_at)}. These are the settings it had then.`}
      {data.mod_version && ` Feast & Famine ${data.mod_version}.`}
    </p>
  );
}

function Facts({ items }: { items: Array<{ label: string; value: string; note?: string } | null | false> }) {
  return (
    <dl className="smp-facts">
      {items.map(
        (item) =>
          item && (
            <div key={item.label + item.value}>
              <dt>{item.label}</dt>
              <dd>
                <strong>{item.value}</strong>
                {item.note && <span>{item.note}</span>}
              </dd>
            </div>
          ),
      )}
    </dl>
  );
}

/** A state's name in its color. */
const StateCell = ({ id, name }: { id: FafStateId; name: Name }) => (
  <th scope="row" className="smp-state-name" data-state={id}>
    {name(id)}
  </th>
);

/** Tables are wider than a phone, so they scroll, with the keyboard too. */
const Table = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="hn-table-wrap smp-table" role="region" aria-label={label} tabIndex={0}>
    <table className="hn-table">{children}</table>
  </div>
);

const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? ""));

function Timings({ timings, name }: { timings: FafTimings; name: Name }) {
  const { champion, surge, warning, blights_per_day: blights } = timings;
  const stages = timings.states.filter((state) => state.tiers.length > 0);
  return (
    <section aria-labelledby="timings-title">
      <div className="smp-section-head">
        <h2 id="timings-title">Timings</h2>
      </div>
      <p className="smp-intro">Time only counts while the server is running. How long a state really lasts is different every time.</p>
      <Table label="How long states last">
        <thead>
          <tr>
            <th scope="col">State</th>
            <th scope="col">Lasts on average</th>
            <th scope="col">May change every</th>
          </tr>
        </thead>
        <tbody>
          {timings.states.map((state) => (
            <tr key={state.id}>
              <StateCell id={state.id} name={name} />
              <td>{state.average_seconds === null ? "Until staff change it" : duration(state.average_seconds)}</td>
              <td>{state.reconsiders ? between(state.reconsiders) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      <Facts
        items={[
          blights !== null && { label: "Blights a day", value: blights.toLocaleString(undefined, { maximumFractionDigits: 2 }), note: "On average" },
          warning && { label: "Warning before a change", value: between(warning) },
          champion && {
            label: "A Scourge appears",
            value: `${between(champion.appears_after)} into a Blight`,
            note: champion.warning_seconds > 0 ? `Announced ${duration(champion.warning_seconds)} before` : undefined,
          },
          surge && {
            label: "Blight Surges last",
            value: between(surge.duration),
            note: `During ${list(surge.states.map(name))}. Not in its first ${duration(surge.quiet_seconds)}, and at least ${duration(surge.cooldown_seconds)} apart`,
          },
          timings.endless_night && { label: "Night during a Blight", value: "Endless", note: "Morning comes when it passes" },
          ...stages.map((state) => ({
            label: `${name(state.id)} grows older`,
            value: state.tiers.map((tier) => tier.name).join(" → "),
            note: state.tiers
              .filter((tier) => tier.from_seconds > 0)
              .map((tier) => `${tier.name} after ${duration(tier.from_seconds)}`)
              .join(", "),
          })),
        ]}
      />
    </section>
  );
}

function Drops({ drops, now, name }: { drops: FafDrops; now: FafStateId | undefined; name: Name }) {
  const { surge, farming } = drops;
  const rotation = drops.bounty_rotation ?? 0;
  const rotating = drops.bounties.filter((bounty) => bounty.rotates).length;
  return (
    <section aria-labelledby="drops-title">
      <div className="smp-section-head">
        <h2 id="drops-title">Drops</h2>
      </div>
      <p className="smp-intro">The worse the world is, the more its monsters are worth.</p>
      <Table label="What each state changes about drops">
        <thead>
          <tr>
            <th scope="col">State</th>
            <th scope="col">Rare drops</th>
            <th scope="col">Bonus drop per kill</th>
            <th scope="col">Blighted monsters</th>
            <th scope="col">Illusioners</th>
          </tr>
        </thead>
        <tbody>
          {drops.states.map((state) => (
            <tr key={state.id}>
              <StateCell id={state.id} name={name} />
              <td>{state.rare_multiplier === 1 ? "As usual" : times(state.rare_multiplier)}</td>
              <td>{state.bonus_chance ? percent(state.bonus_chance) : "–"}</td>
              <td>{state.blighted ? percent(state.blighted) : "–"}</td>
              <td>{state.illusioners ? percent(state.illusioners) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      <Facts
        items={[
          drops.blighted_bonus_multiplier !== 1 && {
            label: "Blighted Creatures",
            value: `${times(drops.blighted_bonus_multiplier)} bonus drops`,
            note: "Stronger versions of ordinary monsters",
          },
          !!drops.special_food && {
            label: drops.special_food.name,
            value: `${percent(drops.special_food.chance)} of Blighted Creatures`,
            note: `Eaten in a ${name("blight")}, it keeps the hunger away for ${duration(drops.special_food.relief_seconds)}`,
          },
          surge && {
            label: "During a Blight Surge",
            value: `${times(surge.rare_multiplier)} rare, ${times(surge.bonus_multiplier)} bonus drops`,
            note: `On top of the state's own, with ${times(surge.blighted_multiplier)} Blighted Creatures`,
          },
          drops.golden_apple_chance !== null && {
            label: `Golden apples in ${name("plenty")}`,
            value: percent(drops.golden_apple_chance),
            note: "Of the apples that fall from leaves",
          },
          farming && {
            label: "Farming one spot",
            value: `${farming.full_kills} kills count in full`,
            note: `In ${duration(farming.window_seconds)}. After ${farming.no_kills} nothing extra drops`,
          },
        ]}
      />
      <BonusPool drops={drops} now={now} name={name} />
      {drops.bounties.length > 0 && (
        <>
          <h3 className="smp-subhead">Bounties</h3>
          {rotating > 0 && rotation > 0 && (
            <p className="smp-intro">
              Of those marked “In some {name("blight")}s”, each {name("blight")} has {Math.min(rotation, rotating)}. They only count in that one.
            </p>
          )}
          <ul className="smp-loot-cards">
            {drops.bounties.map((bounty) => (
              <li key={bounty.id}>
                <h4>{bounty.name}</h4>
                {bounty.rotates && <p>In some {name("blight")}s</p>}
                {bounty.description && <p>{bounty.description}</p>}
                <ItemList items={bounty.rewards} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

const ItemName = ({ item }: { item: FafItem }) => (
  <>
    {amount(item) && `${amount(item)} × `}
    {itemName(item)}
    {itemNotes(item) && <small>{itemNotes(item)}</small>}
  </>
);

const ItemList = ({ items }: { items: FafItem[] }) => (
  <ul className="smp-items">
    {items.map((item, index) => (
      <li key={index}>
        <ItemName item={item} />
      </li>
    ))}
  </ul>
);

/** A pool's items with how likely each is, as a bar too. */
function Pool({ pool, state, label }: { pool: FafDrops["pool"]; state: FafStateId; label: string }) {
  const entries = dropsIn(pool, state);
  const most = entries[0]?.share || 1;
  return (
    <ul className="smp-pool" aria-label={label}>
      {entries.map((entry, index) => (
        <li key={index}>
          <span className="smp-pool-item">
            <ItemName item={entry.item} />
          </span>
          <span className="smp-pool-share">{percent(entry.share)}</span>
          <span className="smp-pool-bar" aria-hidden="true">
            <span style={{ width: `${(entry.share / most) * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function BonusPool({ drops, now, name }: { drops: FafDrops; now: FafStateId | undefined; name: Name }) {
  const [chosen, setChosen] = useState<FafStateId | null>(null);
  const states = drops.states.filter((state) => state.bonus_chance > 0 && dropsIn(drops.pool, state.id).length > 0);
  const last = states[states.length - 1];
  if (!last) return null;
  // What's going on now first, or else the state with everything in it.
  const state = states.find(({ id }) => id === (chosen ?? now)) ?? last;
  return (
    <>
      <div className="smp-section-head smp-subhead">
        <h3>What a bonus drop can be</h3>
        <SegmentedControl
          aria-label="State"
          value={state.id}
          onValueChange={setChosen}
          options={states.map(({ id }) => ({ value: id, label: name(id) }))}
        />
      </div>
      <p className="smp-intro">
        In {name(state.id)}, a kill has a {percent(state.bonus_chance)} chance of a bonus drop. When there is one, this is how likely each item is.
      </p>
      <Pool pool={drops.pool} state={state.id} label={`Bonus drops in ${name(state.id)}`} />
    </>
  );
}

/** How strong Blighted Creatures are. */
function Blighted({ blighted }: { blighted: NonNullable<FafCreatures["blighted"]> }) {
  const traits = [...new Set(blighted.mobs.flatMap((mob) => mob.traits))];
  return (
    <section aria-labelledby="blighted-title">
      <div className="smp-section-head">
        <h2 id="blighted-title">Blighted Creatures</h2>
      </div>
      <p className="smp-intro">
        In a famine or a Blight, some monsters are stronger than usual{blighted.scale !== 1 && `, ${times(blighted.scale)} the size`} and hunt you from{" "}
        {blighted.follow_range} blocks away. Each has one trait.
      </p>
      <Table label="How strong Blighted Creatures are">
        <thead>
          <tr>
            <th scope="col">Monster</th>
            <th scope="col">Health</th>
            <th scope="col">Damage</th>
            <th scope="col">Speed</th>
            <th scope="col">Can be</th>
          </tr>
        </thead>
        <tbody>
          {blighted.mobs.map((mob) => (
            <tr key={mob.id}>
              <th scope="row" className="smp-state-name">
                {prettyId(mob.id)}
              </th>
              <td>{times(mob.health)}</td>
              <td>{times(mob.damage)}</td>
              <td>{times(mob.speed)}</td>
              <td>{mob.traits.map(prettyId).join(", ") || "–"}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      <Facts items={traits.map((trait) => ({ label: "Trait", value: prettyId(trait), note: TRAITS[trait] }))} />
    </section>
  );
}

const Abilities = ({ abilities }: { abilities: FafAbility[] }) => (
  <ul className="smp-abilities">
    {abilities.map((ability, index) => (
      <li key={index}>
        <strong>{abilityName(ability.type)}</strong> {abilityText(ability)}
      </li>
    ))}
  </ul>
);

function Stats({ champion }: { champion: FafChampionStats }) {
  const { damage, ranged_damage: ranged } = champion;
  const stats = [
    ["Health", champion.health.toLocaleString()],
    ["Damage", ranged === damage ? damage : `${damage} close, ${ranged} from afar`],
    champion.speed !== 1 && ["Speed", times(champion.speed)],
    champion.scale !== 1 && ["Size", times(champion.scale)],
    champion.knockback_resistance > 0 && ["Knockback", `${percent(champion.knockback_resistance)} less`],
    ["Hunts from", `${champion.follow_range} blocks`],
    champion.totems > 0 && ["Totems of Undying", champion.totems],
  ].filter((stat) => stat !== false) as Array<[string, string | number]>;
  return (
    <dl className="smp-champion-stats">
      {stats.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What it can leave. With several weapons, how likely each of them is. */
function Weapons({ weapons, chance }: { weapons: FafWeapon[]; chance: number }) {
  return (
    <div className="smp-champion-weapon">
      <h4>
        Drops {weapons.length > 1 && "one of these "}
        {percent(chance)} of the time
      </h4>
      <ul className="smp-items">
        {shares(weapons).map((weapon, index) => (
          <li key={index}>
            <ItemName item={weapon} />
            {weapons.length > 1 && <small>{percent(weapon.share)} of its weapons</small>}
            {weaponRules(weapon).map((rule) => (
              <small key={rule} className="smp-weapon-rule">{rule}</small>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Each Scourge ("champion" in the mod's settings) with what the server shares about it: how it fights, what it drops, or both. */
function Scourges({ creatures, drops, name }: { creatures: FafCreatures | null; drops: FafDrops | null; name: Name }) {
  const loot = new Map(shares(drops?.champions ?? []).map((champion) => [champion.id, champion]));
  const fights = new Map((creatures?.champions ?? []).map((champion) => [champion.id, champion]));
  const champions = creatures?.champions.length ? creatures.champions : (drops?.champions ?? []);
  if (champions.length === 0) return null;
  const hunt = drops?.hunt;
  const perPlayer = creatures?.champions[0]?.health_per_player ?? 0;
  return (
    <section aria-labelledby="champions-title">
      <div className="smp-section-head">
        <h2 id="champions-title">Scourges</h2>
      </div>
      <p className="smp-intro">
        {!drops
          ? `A ${name("blight")} can bring Scourges to the world's spawn.`
          : drops.champion_chance === null
            ? "Scourges don't come on their own at the moment."
            : `A ${name("blight")} has a ${percent(drops.champion_chance)} chance to bring a Scourge to the world's spawn by itself.`}
        {!!hunt &&
          hunt.max_champions > 1 &&
          ` When it is defeated, or when none came, players draw out the next by defeating ${hunt.kills} Blighted Creatures${
            hunt.kills_per_player > 0 ? `, and ${hunt.kills_per_player} more for each further player` : ""
          }. At most ${hunt.max_champions} come in a ${name("blight")}, one after the other, each stronger than the last.`}
        {perPlayer > 0 && ` A Scourge has ${percent(perPlayer)} more health for each further player nearby. Two points of health or damage are one heart.`}
      </p>
      <ul className="smp-champions">
        {champions.map(({ id, name: title, color }) => {
          const fight = fights.get(id);
          const drop = loot.get(id);
          const comes = drop && drops?.champion_chance !== null && `${percent(drop.share)} of Scourges`;
          return (
            <li key={id} data-color={color}>
              <h3>{title}</h3>
              <p>{[fight && prettyId(fight.mob), comes].filter(Boolean).join(" · ")}</p>
              {fight && (
                <>
                  <Stats champion={fight} />
                  {fight.abilities.length > 0 && <Abilities abilities={fight.abilities} />}
                  {fight.phases.map((phase) => (
                    <div key={phase.below}>
                      <h4>{phase.below >= 1 ? "At first" : `Below ${percent(phase.below)} health`}</h4>
                      <Abilities abilities={phase.abilities} />
                    </div>
                  ))}
                </>
              )}
              {/* The site can be newer than the API, which then sends no weapons. */}
              {drop?.weapons?.length ? <Weapons weapons={drop.weapons} chance={drop.weapon_chance} /> : null}
            </li>
          );
        })}
      </ul>
      {drops && drops.champion_rolls > 0 && drops.champion_pool.length > 0 && (
        <>
          <p className="smp-intro smp-champion-loot">
            In a {name("blight")}, every Scourge also drops {drops.champion_rolls === 1 ? "one of these" : `${drops.champion_rolls} times from this list`}:
          </p>
          <Pool pool={drops.champion_pool} state="blight" label="Scourge loot" />
        </>
      )}
    </section>
  );
}
