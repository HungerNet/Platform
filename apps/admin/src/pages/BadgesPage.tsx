import type { ProfileBadge } from "@hungernet/types";
import { useApiQuery, useAuth, useRefresh, useSudo } from "@hungernet/auth";
import {
  Avatar,
  Badge,
  BADGE_ICONS,
  BadgeIcon,
  Button,
  Callout,
  ColorField,
  DataTable,
  Dialog,
  DialogClose,
  ErrorState,
  Field,
  IconButton,
  Input,
  PageHeader,
  Pagination,
  ProfileBadgeChip,
  relativeTime,
  SearchInput,
  Skeleton,
  Textarea,
  ToggleRow,
  useConfirm,
  usePageTitle,
  useToast,
  type Column,
} from "@hungernet/ui";
import { Pencil, Plus, RotateCcw, Trash2, Users, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { failure, useDebounced, withQuery, type Page } from "../lib";

const PATH = "/admin/badges";
const WHY = "Badges speak for HungerNet on people's profiles.";
const PER_PAGE = 25;
/** As many as the API takes at once. */
const MAX_PICKED = 50;
const FIRST_COLOR = "#f97316";

interface AdminBadge extends ProfileBadge {
  /** Earned: HungerNet decides who has it. */
  automatic: boolean;
  holders: number;
  /** How an automatic badge looks unless it's changed. */
  original: ProfileBadge | null;
}

interface Person {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
}

interface Holder extends Person {
  given_at: string | null;
}

export function BadgesPage() {
  usePageTitle("Badges", "HungerNet Admin");
  const badges = useApiQuery<AdminBadge[]>(PATH);
  const [editing, setEditing] = useState<AdminBadge | "new" | null>(null);
  const [giving, setGiving] = useState<AdminBadge | null>(null);

  const columns: Column<AdminBadge>[] = [
    {
      key: "badge",
      header: "Badge",
      cell: (badge) => (
        <span className="admin-badge-cell">
          <ProfileBadgeChip badge={badge} />
          {badge.automatic && <Badge>Automatic</Badge>}
        </span>
      ),
    },
    { key: "description", header: "Description", hideBelow: 800, cell: (badge) => <span className="admin-badge-description hn-muted">{badge.description}</span> },
    { key: "holders", header: "People", align: "end", hideBelow: 480, cell: (badge) => badge.holders.toLocaleString() },
    {
      key: "actions",
      header: "Actions",
      actions: true,
      cell: (badge) => (
        <span className="admin-badge-actions">
          <IconButton size="sm" label={`People with ${badge.label}`} icon={<Users />} onClick={() => setGiving(badge)} />
          <IconButton size="sm" label={`Edit ${badge.label}`} icon={<Pencil />} onClick={() => setEditing(badge)} />
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Badges"
        description="Shown on people's profiles. Make your own and choose who gets them; HungerNet gives the automatic ones by itself."
        actions={
          <Button variant="primary" leadingIcon={<Plus />} onClick={() => setEditing("new")}>
            New badge
          </Button>
        }
      />
      {badges.error && !badges.data ? (
        <ErrorState bordered error={badges.error} onRetry={() => void badges.reload()} />
      ) : (
        <DataTable caption="Badges" columns={columns} rows={badges.data} loading={badges.loading} rowKey={(badge) => badge.key} skeletonRows={3} />
      )}
      {editing && (
        <BadgeEditor
          badge={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            void badges.reload();
            // A new badge is of no use until somebody has it.
            if (editing === "new" && saved) setGiving(saved);
            setEditing(null);
          }}
        />
      )}
      {giving && <BadgePeople badge={giving} onClose={() => setGiving(null)} />}
    </>
  );
}

/* ── Making one ────────────────────────────────────────────────────────────────────── */

type Look = Omit<ProfileBadge, "key">;

const lookOf = ({ label, description, color, icon }: Look): Look => ({ label, description, color, icon });

function BadgeEditor({
  badge,
  onClose,
  onSaved,
}: {
  badge: AdminBadge | null;
  onClose: () => void;
  /** With the badge as saved, or `null` after deleting it. */
  onSaved: (badge: AdminBadge | null) => void;
}) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const confirm = useConfirm();
  const toast = useToast();
  const [draft, setDraft] = useState<Look>(badge ? lookOf(badge) : { label: "", description: "", color: FIRST_COLOR, icon: "award" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (change: Partial<Look>) => setDraft((current) => ({ ...current, ...change }));
  const original = badge?.original && lookOf(badge.original);

  async function save() {
    setBusy(true);
    setError("");
    try {
      const saved = await withSudo(
        () =>
          badge
            ? client.request<AdminBadge>(`${PATH}/${badge.key}`, { method: "PUT", body: JSON.stringify(draft) })
            : client.post<AdminBadge>(PATH, draft),
        WHY,
      );
      toast.success(badge ? "Badge saved" : `${saved.label} created`);
      onSaved(saved);
    } catch (cause) {
      setError(failure(cause, "Couldn't save this badge.") ?? "");
      setBusy(false);
    }
  }

  async function remove() {
    if (!badge) return;
    const ok = await confirm({
      title: `Delete ${badge.label}?`,
      description: badge.holders === 0 ? "Nobody has it." : `${badge.holders === 1 ? "The one person who has it loses" : `All ${badge.holders.toLocaleString()} people who have it lose`} it. This can't be undone.`,
      confirmLabel: "Delete badge",
      tone: "danger",
      onConfirm: () => withSudo(() => client.delete(`${PATH}/${badge.key}`), WHY),
    });
    if (ok) {
      toast.success(`${badge.label} deleted`);
      onSaved(null);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={badge ? `Edit ${badge.label}` : "New badge"}
      description={original ? "You can change how it looks. HungerNet still decides who has it." : undefined}
      dismissible={!busy}
      onSubmit={() => void save()}
      footer={
        <>
          {original && (
            <Button
              leadingIcon={<RotateCcw />}
              disabled={busy || JSON.stringify(draft) === JSON.stringify(original)}
              onClick={() => setDraft(original)}
              style={{ marginRight: "auto" }}
            >
              Reset
            </Button>
          )}
          {badge && !original && (
            <Button variant="danger-soft" leadingIcon={<Trash2 />} disabled={busy} onClick={() => void remove()} style={{ marginRight: "auto" }}>
              Delete
            </Button>
          )}
          <DialogClose asChild>
            <Button disabled={busy}>Cancel</Button>
          </DialogClose>
          <Button type="submit" variant="primary" loading={busy} disabled={!draft.label.trim() || !draft.description.trim()}>
            {badge ? "Save badge" : "Create badge"}
          </Button>
        </>
      }
    >
      <div className="admin-badge-preview" role="group" aria-label="Preview">
        <ProfileBadgeChip badge={{ ...draft, label: draft.label.trim() || "Your badge" }} />
      </div>
      <Field label="Name">
        <Input value={draft.label} maxLength={40} autoFocus onChange={(event) => set({ label: event.target.value })} />
      </Field>
      <Field label="Description" hint="What it's for. People see the start when they point at the badge, and all of it when they open it.">
        <Textarea rows={3} maxLength={500} value={draft.description} onChange={(event) => set({ description: event.target.value })} />
      </Field>
      {original && (
        <ToggleRow
          label="Use each profile's own colour"
          checked={draft.color === null}
          onCheckedChange={(on) => set({ color: on ? null : (badge?.color ?? FIRST_COLOR) })}
        />
      )}
      {draft.color !== null && <ColorField label="Colour" value={draft.color} onChange={(color) => set({ color })} picker />}
      <div className="hn-field">
        <span className="hn-label">Icon</span>
        <div className="admin-badge-icons" role="group" aria-label="Icon">
          {Object.keys(BADGE_ICONS).map((icon) => (
            <button
              key={icon}
              type="button"
              aria-label={icon.replace("-", " ")}
              title={icon.replace("-", " ")}
              aria-pressed={icon === draft.icon}
              onClick={() => set({ icon })}
            >
              <BadgeIcon badge={{ icon, color: icon === draft.icon ? draft.color : null }} size={18} />
            </button>
          ))}
        </div>
      </div>
      {error && <Callout tone="danger">{error}</Callout>}
    </Dialog>
  );
}

/* ── Giving it ─────────────────────────────────────────────────────────────────────── */

function BadgePeople({ badge, onClose }: { badge: AdminBadge; onClose: () => void }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const refresh = useRefresh();
  const toast = useToast();
  const [offset, setOffset] = useState(0);
  const [taking, setTaking] = useState<string | null>(null);
  const holders = useApiQuery<Page<Holder>>(withQuery(`${PATH}/${badge.key}/holders`, { offset, limit: PER_PAGE }), { keepPrevious: true });

  async function take(person: Holder) {
    setTaking(person.id);
    try {
      await withSudo(() => client.delete(`${PATH}/${badge.key}/holders/${person.id}`), WHY);
      // The page would be empty without its last person.
      if (holders.data?.items.length === 1 && offset > 0) setOffset(offset - PER_PAGE);
      await refresh(PATH);
      toast.success(`${person.display_name} no longer has ${badge.label}`);
    } catch (cause) {
      const message = failure(cause, "Try again.");
      if (message) toast.error("Couldn't take the badge away", message);
    } finally {
      setTaking(null);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      icon={<BadgeIcon badge={badge} />}
      title={badge.label}
      description={badge.automatic ? "HungerNet gives this badge by itself, so you can't change who has it." : "People get a notification when you give them a badge."}
    >
      {!badge.automatic && <GiveBadge badge={badge} />}
      <div className="hn-stack" style={{ gap: "var(--space-2)" }}>
        <span className="hn-label">{holders.data ? `${holders.data.total.toLocaleString()} ${holders.data.total === 1 ? "person has" : "people have"} it` : "People who have it"}</span>
        {holders.error && !holders.data ? (
          <ErrorState error={holders.error} onRetry={() => void holders.reload()} />
        ) : !holders.data ? (
          <Skeleton height={48} />
        ) : (
          <ul className="admin-people">
            {holders.data.items.map((person) => (
              <PersonRow key={person.id} person={person} detail={person.given_at ? `given ${relativeTime(person.given_at)}` : undefined}>
                {!badge.automatic && (
                  <IconButton size="sm" label={`Take ${badge.label} from ${person.display_name}`} icon={<X />} disabled={taking !== null} onClick={() => void take(person)} />
                )}
              </PersonRow>
            ))}
          </ul>
        )}
        {holders.data && holders.data.total > PER_PAGE && (
          <Pagination offset={offset} limit={PER_PAGE} total={holders.data.total} noun="people" onChange={setOffset} />
        )}
        <p className="hn-hint">Profiles only list people whose own profile is public.</p>
      </div>
    </Dialog>
  );
}

function GiveBadge({ badge }: { badge: AdminBadge }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const refresh = useRefresh();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Person[]>([]);
  const [busy, setBusy] = useState(false);
  const q = useDebounced(query.trim());
  const found = useApiQuery<Person[]>(q ? withQuery(`${PATH}/${badge.key}/candidates`, { q }) : null, { keepPrevious: true });
  const results = q ? found.data?.filter((person) => !picked.some((other) => other.id === person.id)) : undefined;

  async function give() {
    setBusy(true);
    try {
      const { given } = await withSudo(
        () => client.post<{ given: number }>(`${PATH}/${badge.key}/holders`, { user_ids: picked.map((person) => person.id) }),
        WHY,
      );
      toast.success(`${badge.label} given to ${given === 1 ? "1 person" : `${given} people`}`);
      setPicked([]);
      setQuery("");
      await refresh(PATH);
    } catch (cause) {
      const message = failure(cause, "Try again.");
      if (message) toast.error("Couldn't give the badge", message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hn-stack" style={{ gap: "var(--space-3)" }}>
      <Field label="Give it to" hint={picked.length >= MAX_PICKED ? `That's the most at once. Give it to these ${MAX_PICKED} first.` : undefined}>
        <SearchInput value={query} placeholder="Search by name or username" onChange={(event) => setQuery(event.target.value)} />
      </Field>
      {Boolean(q && found.error) && <p className="hn-field-error">Couldn&apos;t search. Try again.</p>}
      {results && (
        <ul className="admin-people" aria-label="Search results">
          {results.map((person) => (
            <PersonRow key={person.id} person={person}>
              <Button
                size="sm"
                leadingIcon={<Plus />}
                aria-label={`Add ${person.display_name}`}
                disabled={busy || picked.length >= MAX_PICKED}
                onClick={() => setPicked((current) => [...current, person])}
              >
                Add
              </Button>
            </PersonRow>
          ))}
          {results.length === 0 && <li className="hn-subtle">Nobody else matches who doesn&apos;t have it yet.</li>}
        </ul>
      )}
      {picked.length > 0 && (
        <>
          <ul className="admin-badge-picked" aria-label="Picked">
            {picked.map((person) => (
              <li key={person.id}>
                <Avatar src={person.avatar_url} name={person.display_name} size={18} />
                <span>@{person.username}</span>
                <button
                  type="button"
                  aria-label={`Remove ${person.display_name}`}
                  disabled={busy}
                  onClick={() => setPicked((current) => current.filter((other) => other.id !== person.id))}
                >
                  <X size={12} />
                </button>
              </li>
            ))}
          </ul>
          <Button variant="primary" loading={busy} onClick={() => void give()}>
            Give to {picked.length === 1 ? "1 person" : `${picked.length} people`}
          </Button>
        </>
      )}
    </div>
  );
}

function PersonRow({ person, detail, children }: { person: Person; detail?: string; children?: ReactNode }) {
  return (
    <li>
      <Avatar src={person.avatar_url} name={person.display_name} size={32} />
      <div className="hn-table-person-text">
        <span>{person.display_name}</span>
        <span>
          @{person.username}
          {detail && `, ${detail}`}
        </span>
      </div>
      {children}
    </li>
  );
}
