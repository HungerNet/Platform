# Projects

HungerNet.dev is the **canonical project directory**. Every project is one record with an owner, optional maintainers and a lifecycle state. Product sites don't keep their own lists; they show **collections** of directory projects (iFamished shows the `ifamished` collection; the hub's Featured row is the `hungernet` collection).

- **Creators** create and edit projects on hungernet.dev (`/new`, `/p/<slug>/edit`, `/me/projects`).
- **Moderators** (`admin.projects.manage`) use Admin → Projects for moderation only: state changes, ownership transfer, deletion, collections and the shared taxonomy. Full editing for moderators also happens on the hub (the editor accepts moderators).

## Permissions

| Node | Lets you |
| --- | --- |
| `projects.create` | create projects (as drafts) and edit your own |
| `projects.publish` | publish or unlist your own projects without review |
| `admin.projects.manage` | moderate every project, collections and taxonomy |

The `member` role has no nodes, so creating projects needs a role that grants `projects.create`. Without `projects.publish`, "Publish" moves a project to **pending** (submitted for review); a moderator publishes it.

## States

| State | Listed in directory/search | Page reachable | Who sees it |
| --- | --- | --- | --- |
| `draft` | no | no | owner, maintainers, moderators |
| `pending` | no | no | same; waiting for a moderator |
| `published` | yes | yes | everyone |
| `unlisted` | no (still shown in collections it belongs to) | yes | everyone with the link |
| `archived` | no | no | owner, maintainers, moderators |

## People

One **owner** and any number of **maintainers** (`project_members`). Maintainers edit everything except people and deletion. Only the owner (or a moderator) adds/removes maintainers or deletes the project; ownership transfer is moderator-only (Admin → Projects, requires [Sudo Mode](sudo-mode.md)).

## Data model

| Table | Purpose |
| --- | --- |
| `projects` | slug, title, description, tagline, body (Markdown), category, state, icon/banner URLs, bullets, fixed links (website, GitHub, Modrinth, PyPI), `extra_links`, credit (`creator_id`), status label, `published_at` |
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
| `GET /projects?q&category&tag&owner&credit&sort=updated\|title\|new` | published projects |
| `GET /projects?collection=<key>` (alias `?site=<key>`, kept for compatibility) | a collection in its order (published + unlisted) |
| `GET /projects/meta` | categories with counts, tags, credits, statuses, collections, total |
| `GET /projects/{slug}` (`?site=` still accepted) | one published or unlisted project |
| `GET /collections/{key}` | collection metadata |

Signed in (mutations need CSRF):

| Request | Who |
| --- | --- |
| `GET /projects/mine` | your projects (owner or maintainer) |
| `POST /projects` | `projects.create` or moderator; created as `draft` |
| `GET /projects/{id}/edit` · `PUT /projects/{id}` | owner, maintainer, moderator |
| `POST /projects/{id}/state {state}` | owner/maintainer (publish becomes `pending` without `projects.publish`), moderator |
| `POST` / `DELETE /projects/{id}/media/{icon\|banner}` | owner, maintainer, moderator |
| `POST /projects/{id}/members {username}` · `DELETE /projects/{id}/members/{username}` | owner, moderator (a maintainer may remove themselves) |
| `DELETE /projects/{id}` | owner, moderator |

Admin (`/admin`, `admin.access` + `admin.projects.manage`): `GET /projects`, `POST /projects/{id}/state`, `POST /projects/{id}/owner` (sudo), `DELETE /projects/{id}` (sudo), collections CRUD and `PUT /collections/{key}/projects` (order), `…/project-taxonomy/{tags|creators|statuses}`.

## Migration from the per-site catalog

`20261219_project_directory` converts the old data losslessly (the downgrade reverses it): each site with publications becomes a collection with the same key and order; projects published to `hungernet` become `published`, projects published only elsewhere become `unlisted` (still shown on their site), unpublished ones become `draft`; the earliest superuser becomes owner of existing projects; creator labels are kept as credits. See [deployment/redesign-release.md](deployment/redesign-release.md).
