# Admin app and permissions

## Access

The admin app (and every `/admin/*` API route, via `require_admin_access`) requires the **`admin.access`** node. The profile menu shows **Admin** only to users holding it — having other, unrelated nodes is not enough. Inside the app each section is shown only with its own node:

| Node | Grants |
| --- | --- |
| `admin.access` | open the admin app / call the admin API at all |
| `admin.users.read` | Users list and details |
| `admin.users.update` | edit, suspend, delete users |
| `admin.users.security` | with it: change their email address, reset two-factor, send a password reset |
| `admin.roles.manage` | edit roles, assign/revoke roles |
| `admin.roles.create` | create roles |
| `admin.audit.read` | Audit log |
| `admin.sso.manage` | SSO providers ([sso.md](sso.md)) |
| `admin.email.read` / `admin.email.manage` / `admin.email.send` | Email: look / configure / write to people ([email.md](email.md)) |
| `admin.errors.manage` | Errors ([error-tracking.md](error-tracking.md)) |
| `admin.backups.manage` | Backups ([backups.md](backups.md)) |
| `admin.minecraft.manage` | Minecraft servers and their tokens ([minecraft.md](minecraft.md)) |
| `admin.hungerapi.review` / `admin.hungerapi.manage` | HungerAPI: answer requests and revoke tokens / what can be asked for and the connection ([hungerapi.md](hungerapi.md)) |
| `admin.badges.manage` | Badges: make them and choose who gets them ([profiles-and-presence.md](profiles-and-presence.md#badges)) |
| `admin.projects.manage` | Project moderation, collections, categories, taxonomy ([projects.md](projects.md)) |
| `projects.submit` / `projects.official` | Not admin nodes: ask for / get a place in the official directory for your own projects (anyone can publish to their profile) |
| `invitations.unlimited` | Not an admin node: no [limit on inviting people](projects.md#people) to teams and projects, or offering them one |

Registry: `PERMISSIONS` in `backend/app/services/permission_service.py`. Unknown nodes are never granted.

## Roles

- `member` (system): assigned at sign-up, no nodes.
- `superuser` (system, requires MFA): every node. The [superuser account](authentication.md#the-superuser) holds it.
- Custom roles: lowercase alphanumeric key, colour, optional `requires_mfa`, any registered nodes. A role with an `admin.*` node always requires MFA. Grant admin areas by combining `admin.access` with the section nodes (e.g. a "Curator" role = `admin.access` + `admin.projects.manage`).

Safeguards:

- **Grant ceiling.** Only superusers can grant anything. Everyone else can only create, edit, assign or revoke roles whose nodes they hold themselves, and never the `superuser` role. The role editor disables nodes you don't hold, and the API enforces it (`permission_service`).
- **Protected superusers.** Non-superusers can't edit, suspend, delete, reset or change the roles of a superuser account. The same goes for any account with a permission they don't hold themselves.
- System roles can't be edited. You can't remove your own superuser role, disable or delete yourself, or remove, disable or delete the last active superuser.
- **Sudo Mode** is required for: user suspend/restore/delete, sign-out-everywhere, 2FA reset, role assignment changes, role create/edit/delete, provider changes, email connections, senders and settings, Minecraft servers and tokens, HungerAPI, project owner transfer and project deletion ([sudo-mode.md](sudo-mode.md)).
- Everything is written to the audit log (actor, target, action, request id; never secrets).

## Sections

- **Overview:** counters, projects waiting for review, recent audit events.
- **Users:** server-side search, status and role filters, pagination (state in the URL). User detail: profile edit, roles, sessions, activity; actions menu for suspend/restore, sign out everywhere, reset 2FA, send a password reset, write an email, delete (typed confirmation). Deleting lists the projects and teams that go with the account, and needs shared teams to be handed on first ([authentication.md](authentication.md#deleting-an-account)).
- **Roles:** list, permission matrix, editor with grouped nodes, colour, requires-MFA.
- **Badges:** make badges (name, description, colour, icon), search for people and give or take them. The automatic ones can look different or be reset, but not be given, taken or deleted.
- **Projects:** moderation (state, owner transfer, delete), featured collections (drag to order), tags/credits/statuses. Editing happens on hungernet.dev.
- **Email:** delivery at a glance, connections and their domains, senders, outbox, blocked addresses, template previews, compose, settings.
- **Hunger SMP:** servers, whether their mod and the Discord bot are connected, and a token for each; Feast & Famine: which server's timings and drops hungersmp.com shows ([minecraft.md](minecraft.md#feast--famine)); and [HungerAPI](hungerapi.md): requests, tokens, what people can ask for, and the connection to HungerBridge. `/minecraft`, where the servers were, leads there.
- **Errors:** failures in the API and in browsers, grouped.
- **Backups:** past runs and "Back up now". Restoring is a command on the server.
- **Audit:** search, actor, action, target and date-range filters.
- **Sign-in providers:** configure, test and remove SSO providers ([sso.md](sso.md)). `/sso` still works as an alias.
