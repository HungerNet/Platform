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

## People

One **owner** and any number of **maintainers** (`project_members`). Maintainers edit everything except people and deletion. Only the owner (or a moderator) adds/removes maintainers or deletes the project; ownership transfer is moderator-only (Admin → Projects, requires [Sudo Mode](sudo-mode.md)).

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
