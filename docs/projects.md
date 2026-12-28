# Projects

HungerNet.dev is the **canonical project directory**. Every project is one record with an owner, optional maintainers, a visibility **state** and a directory **listing**. Anyone with an account can publish projects to their profile; a place in the **official directory** is what permissions control. Product sites don't keep their own lists; they show **collections** of directory projects (iFamished shows the `ifamished` collection; the hub's Featured row is the `hungernet` collection).

- **Everyone signed in** creates and edits projects on hungernet.dev (`/new`, `/project/<slug>/edit`, `/me/projects`). Published projects show on their profile.
- **Moderators** (`admin.projects.manage`) use Admin → Projects for moderation only: directory requests (approve / decline), state changes, ownership transfer, deletion, collections, categories and the shared taxonomy. Full editing for moderators also happens on the hub (the editor accepts moderators).

## Permissions

| Node | Lets you |
| --- | --- |
| (none) | create projects, publish them to your profile, unlist, archive, delete |
| `projects.submit` | ask for a place in the official directory (a moderator reviews it) |
| `projects.official` | add your projects to the official directory without review |
| `admin.projects.manage` | moderate every project, directory requests, collections, categories and taxonomy |

The `member` role has no nodes, which is enough for personal projects. Each account can own up to 50 projects (`MAX_OWNED_PROJECTS`; moderators are exempt). `20261221_personal_projects` renamed the old nodes (`projects.create` → `projects.submit`, `projects.publish` → `projects.official`) and moved existing grants with them.

## States (visibility, the owner's choice)

| State | Page reachable | Shown |
| --- | --- | --- |
| `draft` | no | to owner, maintainers, moderators |
| `published` | yes | on the owner's (and maintainers') profiles; in the directory and search if `official` |
| `unlisted` | yes, by link | nowhere listed (still shown in collections it belongs to) |
| `archived` | no | to owner, maintainers, moderators |

## Listing (the official directory)

| Listing | Page | In directory/search | Set by |
| --- | --- | --- | --- |
| `personal` | `/user/<owner>/<slug>` | no | default for new projects; owner leaving the directory; a moderator declining |
| `requested` | `/user/<owner>/<slug>` | no | owner with `projects.submit` asking; waits in Admin → Projects → "Awaiting review" |
| `official` | `/project/<slug>` | yes (when `published`) | owner with `projects.official`; a moderator approving |

Slugs stay globally unique, so a project keeps its slug when its listing changes. All page routes resolve any project and redirect to the canonical one (`projectPath()` in `@hungernet/api-client`), so old links keep working.

## Community features

| Feature | How it works |
| --- | --- |
| **Teams** | `teams` + `team_members` (one `owner`, `admin`s, `member`s). A project can belong to one team (`projects.team_id`): members edit it, owners/admins manage it like its owner. Personal team projects live at `/team/<team>/<slug>`. Pages: `/team/<slug>`, `/team/<slug>/settings`, `/me/teams`. People join by [accepting an invitation](#people). Up to 10 owned teams and 100 members each. Deleting a team keeps its projects with their own owners. |
| **Stars** | `project_stars`; `projects.star_count` is kept in sync (without touching `updated_at`). In the official directory, GitHub stars and Modrinth followers of the linked repository and project are added (`projects.external_stars`); on personal projects they aren't, as nobody checked the links. The API's `star_count` is the total. Directory sort "Most starred"; profiles list what a person starred. |
| **Pins** | `project_pins`: up to 6 projects you own or maintain, shown first on your profile (`/me/projects` → pin icon). |
| **Gallery** | `project_images` (ordered, captioned, up to 24), uploaded like icons; editor Media tab, project page Gallery tab with a lightbox. Files are deleted with the image or the project. |
| **Releases** | `project_releases` (version, channel release/beta/alpha, Markdown notes, download link, date); editor Releases tab, and the project's own [Releases page](#releases). Public only for public projects. |
| **Watching** | `project_watches`: signed-in people press Watch on a project to hear about its releases ([Watching and notifications](#watching-and-notifications)). |
| **Reports** | `project_reports`: signed-in people report public projects (not their own; one open report per project; 10 a day). Admin → Projects → Reports: mark handled or dismiss. |
| **Changes after the review** | When someone without `projects.official` changes an official project's title or links, adds links to new places to its text, or publishes a download from elsewhere, it goes to Admin → Projects → Reports as "Changed since review" (`services/project_review.py`). Nothing is held back. |
| **Takedown** | `projects.taken_down_at` / `takedown_reason`: hides a project from every public surface whatever its state, and resolves its open reports. Editors see the reason in the editor. |
| **Listing notes** | `projects.listing_note`: a moderator's note when declining or removing a directory listing; shown to editors, cleared when they ask again. |
| **Order** | Moderators arrange the directory in Admin → Projects → Directory order (`projects.directory_position`). It's how `/projects` is sorted until someone picks another order, and what `GET /projects` answers without a `sort`. Projects without a place come last, the last updated first. Profiles and teams go by last update. |
| **Works with** | Mod loaders and Minecraft versions, shown on the project's page and offered as filters in the directory (`?loader=` and `?version=` there, `loader` and `game_version` in the API). Not tags: a tag can't have a loader's name. What editors choose in the Details tab (`projects.loaders`, `projects.game_versions`; the versions come from Mojang's list, `minecraft_versions.py`) and what the linked Modrinth project has published are added together (`compatibility.py`). `project_compatibility` has every pair: with both filters, the loader has to work on that version. Snapshots are left out. A new loader is a line in `LOADERS` (`db/models/project.py`). |
| **Live stats** | `GET /projects/{slug}/stats` reads `github.com/<owner>/<repo>` and `modrinth.com/<type>/<slug>` links and caches GitHub stars/forks/latest release and Modrinth downloads/followers/latest version on the project for an hour (`project_stats.py`). A failed fetch keeps the previous numbers. Official projects nobody looks at are refreshed once a day, for their stars and what they work with. |

Endpoints are listed at the top of `backend/app/api/v1/endpoints/project_community.py` and `teams.py`; moderation (`/admin/projects/{id}/takedown`, `/admin/project-reports`) is in `admin_projects.py`.

## Releases

Everything about a project's versions is at `<project>/releases` (`/project/<slug>/releases`, and the same below `/user/<owner>/<slug>` and `/team/<team>/<slug>`), linked from the project's tabs and from "Latest release" beside its overview.

- **The latest release** comes first, with its download and notes. It's the newest one on the `release` channel; a project with only betas and alphas shows the newest of those. A newer beta or alpha is mentioned below it.
- **Other releases** are a compact list: notes open in place, stable versions and pre-releases can be told apart, and from 8 on they can be searched.
- **Each release has a page**, `/releases/<version>`, to link to and with its own link preview. Versions that don't work in an address, or that several releases share (one build per Minecraft version, say), go by the release's id. An id always works and becomes the version, so notifications use it (`apps/hungernet/src/releases.ts`).
- Imported releases link to their page on GitHub or Modrinth ("Get on GitHub") instead of a file.
- `#changelog` on a project's page, where releases used to be, leads to the new page.

`GET /projects/{slug}/releases` lists them; `GET /projects/{slug}/releases/{version or id}` answers with one, for link previews.

## Importing releases

An editor can let HungerNet fill in the releases: editor → Releases → **Import releases**, then GitHub or Modrinth (`projects.release_source`). It reads the repository or project linked on the page (the same links as Live stats), so a project needs that link first.

- `release_import.py` checks each such project every 30 minutes (`INTERVAL`), 20 per pass, up to 500 releases each. **Check now** does it at once.
- **What an editor did by hand wins.** An imported release they edited is left alone from then on, one they deleted stays deleted (`projects.releases_ignored`), and a release already written for the same version is matched instead of added twice.
- The first import only fills in the list. Later new releases are announced to watchers like any other.
- When an import fails, the reason is shown in the editor (`release_import_error`) and the releases stay as they were.
- GitHub allows 60 requests an hour without a token and 5,000 with one: set `GITHUB_TOKEN` ([environment.md](environment.md)) when many projects import from it. It needs no permissions.

Endpoints: `GET`/`PUT /projects/{id}/releases/source`, `POST /projects/{id}/releases/import`.

## Syncing the page

An editor can let a project's page (`projects.body`) be its text on another site: editor → Details → Project page → **Text from** (`projects.readme_source`). It follows the project's link to that site. The summary and tagline stay as written.

| Source | Text |
| --- | --- |
| `github` | the repository's README, in Markdown |
| `modrinth` | the project's description |
| `pypi` | the package's description, when its content type is Markdown (or plain text) |

- `readme_sync.py` looks at each page's source once a day, and an hour after one that didn't work, 20 per pass. **Sync now** does it at once (6 times in 10 minutes).
- Choosing a source replaces the page's text. Meanwhile it can't be written by hand; going back to "Written here" keeps the last text to go on from.
- When the link changes, the new one is synced within a few minutes. Removing it turns syncing off.
- When a sync fails, the page stays as it was and the editor shows why (`readme_error`).
- `readme_markdown.py` rewrites what the sites' Markdown doesn't have: common HTML, reference links, and addresses relative to the repository. On Modrinth and PyPI there are no files to link to, so relative links become plain text. Beyond 50,000 characters a link leads to the rest.
- New sites linked from an official project's text go to moderators like any [change after the review](#community-features), as the owner's change when nobody pressed Sync now.
- GitHub's request limit is shared with stats and release imports (`GITHUB_TOKEN`). When it's used up, `README.md` is read from raw.githubusercontent.com, which has no such limit.

Endpoints: `PUT /projects/{id}/readme {source: github|modrinth|pypi|null}`, `POST /projects/{id}/readme/sync`; the state is `readme` in the project's details for editors.

## Watching and notifications

`GET`/`PUT`/`DELETE /projects/{id}/watch` reads, starts and stops watching. When a watched project gets a release, `inbox.announce_releases` puts a notification under the bell in the header of every signed-in site and emails people the way they chose.

People choose **which versions** (all, or only stable ones) and **how emails come** (for each release, a daily or weekly summary, or not at all), once for every project in Account → Notifications, and differently for one project in the menu of its Watching button (`project_watches.versions` and `.email`; empty follows the account). Turning release emails off, or unsubscribing from one, ends them for every project.

Summaries (`release_digest.py`) wait in `release_digest_items` and go out at 08:00 UTC, the weekly one on Mondays, when there's something to tell. One that was missed while the API was down goes out when it's back.

- A release is news for 3 days (`NEWS_WINDOW`): older ones, such as past versions being filled in, are added quietly. Several new ones at once make one notification.
- Only projects a visitor could see are announced, and the person who published the release isn't told about it.
- `GET /notifications`, `GET /notifications/unread`, `POST /notifications/read` and `DELETE /notifications/{id}` serve the bell and hungernet.dev/notifications. Read notifications are kept for 60 days, unread ones for 180.
- For another kind of notification, call `inbox.add(…)` and commit.

## People

One **owner** and any number of **maintainers** (`project_members`). Maintainers edit everything except people and deletion. Only the owner (or a moderator) invites and removes maintainers or deletes the project.

**Invitations.** Nobody is put on a project or in a team without agreeing to it. The owner (for a team also its admins) invites a username; the person finds it under **Your projects** or **Your teams** and accepts or declines. Until then nothing changes, and only the people who can invite see it. An invitation can be withdrawn and lapses after 14 days (table `invitations`). Endpoints: `GET /invitations`, `POST /invitations/{id}/accept|decline`, `DELETE /teams/{slug}/invitations/{username}`, `DELETE /projects/{id}/invitations/{username}`.

So that nobody can be flooded, inviting people and offering them projects needs a confirmed email address (while the platform can send email) and is limited: 30 people an hour, the same person 3 times a week. Somebody gets at most 10 emails an hour about it; more only show in the bell (`services/invitations.py`). The permission `invitations.unlimited` (superusers have it; give it to others with a role) lifts the limits on inviting, but not the one on emails or the confirmed address.

**Ownership transfer** needs no moderator. The owner offers the project to a username (editor → People → Transfer ownership; requires [Sudo Mode](sudo-mode.md)), optionally with a message. The recipient sees it under **Your projects → Ownership offers** and accepts or declines; nothing changes until they accept. On acceptance they become the owner and the previous owner stays on as a maintainer (and can leave). One open offer per project: a new one replaces it, the owner can withdraw it, and it lapses after 14 days. An offer is void if the project changed hands meanwhile, and the usual limit on owned projects applies to the recipient. Moderators can still reassign ownership directly (Admin → Projects), which cancels any open offer. Endpoints: `POST`/`DELETE /projects/{id}/transfer`, `GET /project-transfers`, `POST /project-transfers/{id}/accept|decline` (table `project_transfers`).

## Data model

| Table | Purpose |
| --- | --- |
| `projects` | slug, title, description, tagline, body (Markdown), category, state, listing, icon/banner URLs, bullets, fixed links (website, GitHub, Modrinth, PyPI), `extra_links`, credit (`creator_id`), status label, `published_at` |
| `project_members(project_id, user_id, role)` | owner / maintainers |
| `project_categories(key, name, icon, heading, description, position)` | the kinds of projects, changed in Admin → Projects → Tags & labels. `projects.category` is a key (never changes: it is in links); deleting one leaves its projects without a category. Without a heading or description the sites make one from the name |
| `project_compatibility(project_id, loader, game_version)` | what a project works with, for the filters; made from the project |
| `project_tags` + `project_tag_links(position)` | curated tags |
| `project_creators` | credit labels (team or studio shown as the author) |
| `project_statuses` | status badges (NEW, INDEV, …) |
| `project_collections` + `project_collection_items(position)` | curated, ordered collections (replaced `project_publications`) |

Code blocks that name a language (` ```python `) get colours and a copy button; ` ```python title="bot.py" ` shows a file name. The languages are in `packages/ui/src/highlight.ts`. Bodies are rendered by the safe `Markdown` component in `@hungernet/ui` (React nodes only, no `innerHTML`; links limited to http(s), mailto and relative URLs).

## API

Public (anonymous). Visitors may reuse an answer for a minute; someone signed in always gets the latest (`cache_for_visitors`):

| Request | Returns |
| --- | --- |
| `GET /projects?q&category&tag&credit&loader&game_version&sort=updated\|title\|new\|stars&limit&offset` | published official projects, 100 at most; `X-Total-Count` has how many there are |
| `GET /projects?owner=<username>` | every published project that person owns or maintains (profiles) |
| `GET /projects?collection=<key>` (alias `?site=<key>`, kept for compatibility) | a collection in its order (published + unlisted) |
| `GET /projects/meta` | categories in order, with their page texts and counts, tags, credits, statuses, collections, total |
| `GET /projects/{slug}` (`?site=` still accepted) | one published or unlisted project, personal or official (`listing` says which) |
| `GET /collections/{key}` | collection metadata |

Signed in (mutations need CSRF):

| Request | Who |
| --- | --- |
| `GET /projects/mine` | your projects (owner or maintainer) |
| `POST /projects` | anyone signed in (up to 50 owned); created as `draft` + `personal` |
| `GET /projects/{id}/edit` · `PUT /projects/{id}` | owner, maintainer, moderator |
| `POST /projects/{id}/state {state}` | owner, maintainer, moderator |
| `POST /projects/{id}/listing {listing: personal\|official}` | owner, moderator; `official` becomes `requested` without `projects.official`, and is refused without `projects.submit` either |
| `POST` / `DELETE /projects/{id}/media/{icon\|banner}` | owner, maintainer, moderator |
| `POST /projects/{id}/members {username}` (invites) · `DELETE /projects/{id}/members/{username}` | owner, moderator (a maintainer may remove themselves) |
| `DELETE /projects/{id}` ([Sudo Mode](sudo-mode.md)) | the project's own owner, moderator (`can_delete`); not a team's admins |

Admin (`/admin`, `admin.access` + `admin.projects.manage`): `GET /projects?state&listing&q`, `POST /projects/{id}/state`, `POST /projects/{id}/listing` (approve: `official`, decline: `personal`), `POST /projects/{id}/owner` (sudo), `DELETE /projects/{id}` (sudo), collections CRUD and `PUT /collections/{key}/projects` (order), `…/project-taxonomy/{tags|creators|statuses}`, `…/project-categories` (CRUD by key; `PUT` with every key sets the order).

## Migration from the per-site catalog

`20261219_project_directory` converts the old data losslessly (the downgrade reverses it): each site with publications becomes a collection with the same key and order; projects published to `hungernet` become `published`, projects published only elsewhere become `unlisted` (still shown on their site), unpublished ones become `draft`; the earliest superuser becomes owner of existing projects; creator labels are kept as credits. See [deployment/redesign-release.md](deployment/redesign-release.md).
