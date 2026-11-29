# Projects

Projects are **global** records managed in **Admin → Projects** (`admin.projects.manage`) and **published** to one or more project-supported sites, each with its own order. A project shown on two sites is one row — editing it updates both.

## Project-supported sites

An app is project-supported when `supports_projects=True` in `APPLICATIONS` (`backend/app/core/config.py`) — today **hungernet** and **ifamished** — mirrored by `supportsProjects` in `packages/api-client/src/sites.ts`. To add a site: flip the flag in both places, then render the catalog:

```tsx
const load = useCallback((signal: AbortSignal) => fetchSiteProjects("<site>", signal), []);
return <ProjectGrid load={load} />;
```

`ProjectGrid` / `ProjectCard` (`@hungernet/ui`) reproduce the original card markup and classes; card styles live in `packages/styles/src/sites/components/subcomponents/Projects.css`.

## Data model

| Table | Purpose |
| --- | --- |
| `projects` | `slug`, `title`*, `description`*, `bullets` (JSON list), `website_url`, `github_url`, `modrinth_url`, `pypi_url`, `creator_id`, `status_id` |
| `project_tags` + `project_tag_links(position)` | shared tags; link order = chip order on the card |
| `project_creators` | creator dropdown values |
| `project_statuses` | status badge values (e.g. NEW, INDEV) |
| `project_publications(project_id, site, position)` | publish targets + per-site order |

\* required. Link types are a closed set (website, GitHub, Modrinth, PyPI); only populated links render. The seed migration `20261104_seed_projects` loads the projects the sites used to hardcode, preserving each site's previous order.

## API

Public: `GET /projects?site=<site>` (published, in that site's order) and `GET /projects/{slug}?site=<site>`.

Admin (`/admin`, all require `admin.access` + `admin.projects.manage`, mutations need CSRF):

| Method & path | Does |
| --- | --- |
| `GET /project-sites` | project-supported sites |
| `GET /projects` · `POST /projects` · `PUT /projects/{id}` · `DELETE /projects/{id}` | catalog CRUD; payload includes `tag_ids`, `bullets`, `links`, `creator_id`, `status_id`, `sites` |
| `GET` / `PUT /projects/order/{site}` | read / replace that site's order (`project_ids` must list exactly the published projects) |
| `GET` / `POST /project-taxonomy/{tags\|creators\|statuses}`, `PATCH` / `DELETE …/{id}` | manage lookup values (deleting a tag unlinks it; deleting a creator/status clears it on projects) |

Newly published projects go to the end of that site's order. Slugs are generated from the title and made unique (`-2`, `-3`, …).

## Admin UI

- **Catalog**: search + site filter, list with publication chips, editor with live `ProjectCard` preview, inline tag creation, bullet editor (Enter adds, Alt+↑/↓ reorders), fixed link fields, creator/status dropdowns, publish-to toggles.
- **Site order**: per-site drag-and-drop (`@dnd-kit`; pointer, touch, keyboard — focus the handle, Space, arrows, Space) plus ↑/↓ buttons; saves automatically.
- **Tags, creators & statuses**: inline create, click-to-rename, delete with usage counts.

Reusable components live in `apps/admin/src/components/projects/` (`SortableList`, `TagPicker`, `BulletListEditor`, `EntityListEditor`, `ProjectEditor`).
