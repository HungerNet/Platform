# Projects

HungerNet.dev is the **canonical project directory**. Every project is one record with an owner, optional maintainers, a visibility **state** and a directory **listing**. Anyone with an account can publish projects to their profile; a place in the **official directory** is what permissions control. Product sites don't keep their own lists; they show **collections** of directory projects (iFamished shows the `ifamished` collection; the hub's Featured row is the `hungernet` collection).

- **Everyone signed in** creates and edits projects on hungernet.dev (`/new`, `/p/<slug>/edit`, `/me/projects`). Published projects show on their profile.
- **Moderators** (`admin.projects.manage`) use Admin → Projects for moderation only: directory requests (approve / decline), state changes, ownership transfer, deletion, collections and the shared taxonomy. Full editing for moderators also happens on the hub (the editor accepts moderators).

## Permissions

| Node | Lets you |
| --- | --- |
| (none) | create projects, publish them to your profile, unlist, archive, delete |
| `projects.submit` | ask for a place in the official directory (a moderator reviews it) |
| `projects.official` | add your projects to the official directory without review |
| `admin.projects.manage` | moderate every project, directory requests, collections and taxonomy |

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
| `official` | `/p/<slug>` | yes (when `published`) | owner with `projects.official`; a moderator approving |

Slugs stay globally unique, so a project keeps its slug when its listing changes. Both page routes resolve any project and redirect to the canonical one (`projectPath()` in `@hungernet/api-client`), so old links keep working.

## Community features

| Feature | How it works |
| --- | --- |
| **Teams** | `teams` + `team_members` (one `owner`, `admin`s, `member`s). A project can belong to one team (`projects.team_id`): members edit it, owners/admins manage it like its owner. Personal team projects live at `/team/<team>/<slug>`. Pages: `/team/<slug>`, `/team/<slug>/settings`, `/me/teams`. Up to 10 owned teams and 100 members each. Deleting a team keeps its projects with their own owners. |
| **Stars** | `project_stars`; `projects.star_count` is kept in sync (without touching `updated_at`). Directory sort "Most starred"; profiles list what a person starred. |
| **Pins** | `project_pins`: up to 6 projects you own or maintain, shown first on your profile (`/me/projects` → pin icon). |
| **Gallery** | `project_images` (ordered, captioned, up to 24), uploaded like icons; editor Media tab, project page Gallery tab with a lightbox. Files are deleted with the image or the project. |
| **Releases** | `project_releases` (version, channel release/beta/alpha, Markdown notes, download link, date); editor Releases tab, project page Changelog tab and "Latest release". Public only for public projects. |
| **Reports** | `project_reports`: signed-in people report public projects (not their own; one open report per project; 10 a day). Admin → Projects → Reports: mark handled or dismiss. |
| **Takedown** | `projects.taken_down_at` / `takedown_reason`: hides a project from every public surface whatever its state, and resolves its open reports. Editors see the reason in the editor. |
| **Listing notes** | `projects.listing_note`: a moderator's note when declining or removing a directory listing; shown to editors, cleared when they ask again. |
| **Live stats** | `GET /projects/{slug}/stats` reads `github.com/<owner>/<repo>` and `modrinth.com/<type>/<slug>` links and caches GitHub stars/forks/latest release and Modrinth downloads/followers/latest version on the project for an hour (`project_stats.py`). A failed fetch keeps the previous numbers. |

Endpoints are listed at the top of `backend/app/api/v1/endpoints/project_community.py` and `teams.py`; moderation (`/admin/projects/{id}/takedown`, `/admin/project-reports`) is in `admin_projects.py`.

## People

One **owner** and any number of **maintainers** (`project_members`). Maintainers edit everything except people and deletion. Only the owner (or a moderator) adds/removes maintainers or deletes the project.

**Ownership transfer** needs no moderator. The owner offers the project to a username (editor → People → Transfer ownership; requires [Sudo Mode](sudo-mode.md)), optionally with a message. The recipient sees it under **Your projects → Ownership offers** and accepts or declines; nothing changes until they accept. On acceptance they become the owner and the previous owner stays on as a maintainer (and can leave). One open offer per project: a new one replaces it, the owner can withdraw it, and it lapses after 14 days. An offer is void if the project changed hands meanwhile, and the usual limit on owned projects applies to the recipient. Moderators can still reassign ownership directly (Admin → Projects), which cancels any open offer. Endpoints: `POST`/`DELETE /projects/{id}/transfer`, `GET /project-transfers`, `POST /project-transfers/{id}/accept|decline` (table `project_transfers`).

## Data model

| Table | Purpose |
| --- | --- |
| `projects` | slug, title, description, tagline, body (Markdown), category, state, listing, icon/banner URLs, bullets, fixed links (website, GitHub, Modrinth, PyPI), `extra_links`, credit (`creator_id`), status label, `published_at` |
| `project_members(project_id, user_id, role)` | owner / maintainers |
| `project_tags` + `project_tag_links(position)` | curated tags |
| `project_creators` | credit labels (team or studio shown as the author) |
| `project_statuses` | status badges (NEW, INDEV, …) |
| `project_collections` + `project_collection_items(position)` | curated, ordered collections (replaced `project_publications`) |

Bodies are rendered by the safe `Markdown` component in `@hungernet/ui` (React nodes only, no `innerHTML`; links limited to http(s), mailto and relative URLs).

## API

Public (anonymous, cacheable):

| Request | Returns |
| --- | --- |
| `GET /projects?q&category&tag&credit&sort=updated\|title\|new` | published official projects |
| `GET /projects?owner=<username>` | every published project that person owns or maintains (profiles) |
| `GET /projects?collection=<key>` (alias `?site=<key>`, kept for compatibility) | a collection in its order (published + unlisted) |
| `GET /projects/meta` | categories with counts, tags, credits, statuses, collections, total |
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
| `POST /projects/{id}/members {username}` · `DELETE /projects/{id}/members/{username}` | owner, moderator (a maintainer may remove themselves) |
| `DELETE /projects/{id}` | owner, moderator |

Admin (`/admin`, `admin.access` + `admin.projects.manage`): `GET /projects?state&listing&q`, `POST /projects/{id}/state`, `POST /projects/{id}/listing` (approve: `official`, decline: `personal`), `POST /projects/{id}/owner` (sudo), `DELETE /projects/{id}` (sudo), collections CRUD and `PUT /collections/{key}/projects` (order), `…/project-taxonomy/{tags|creators|statuses}`.

## Migration from the per-site catalog

`20261219_project_directory` converts the old data losslessly (the downgrade reverses it): each site with publications becomes a collection with the same key and order; projects published to `hungernet` become `published`, projects published only elsewhere become `unlisted` (still shown on their site), unpublished ones become `draft`; the earliest superuser becomes owner of existing projects; creator labels are kept as credits. See [deployment/redesign-release.md](deployment/redesign-release.md).
