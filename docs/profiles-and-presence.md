# Profiles, customization, and presence

## Public profile

`https://<hungernet>/user/{username}` (see [routing.md](routing.md)) renders `GET /public/users/{username}`: display name, username, avatar, bio, role badges, presence, custom status, and the profile background. Private or disabled profiles return 404.

Editing happens in **Account → Profile** (`/profile`, the "Settings" entry of the profile menu); the banner and accent colour are in **Account → Appearance**.

The hub page has a header (avatar, names, Follow, Report, Edit profile), then badges, status, bio, links, roles and a stats row, then tabs: **Overview** (About, pinned or recent projects, activity), **Projects**, **Teams** and **Starred**. Teams and Starred only appear when there is something to show and the person hasn't hidden them.

| Feature | How it works |
| --- | --- |
| Links | `profile_links`: up to 8 `{kind, url, label?}`; kinds `website github modrinth discord youtube x bluesky twitch other`; http(s) only. Account guesses the kind from a pasted URL. |
| About | `profile_readme`: Markdown, up to 10,000 characters, rendered with the shared safe `Markdown` component. |
| Accent colour | `accent_color` (`#rrggbb` or `null`). Colours the avatar ring, automatic badges, tab underline and link hover. Unset: the banner gradient's start colour, else neutral. |
| Stats | `stats` in the profile response: public projects, stars on them, Modrinth downloads summed from cached project stats (`null` when none link Modrinth), followers, following, plus `joined_at`. |
| Badges | Automatic ones, and ones made in Admin: see [Badges](#badges). |
| Minecraft | Linked players the person chose to show (`show_on_profile`) and hasn't hidden, with their time played, whether they won the latest week or month, and their best milestones ([minecraft.md](minecraft.md)). |
| Follows | `GET/PUT/DELETE /public/users/{username}/follow` (signed in; up to 1,000). `GET /public/users/{username}/followers` and `/following` list up to 200 people. |
| Activity | `GET /public/users/{username}/activity?limit=` (max 50): projects published, releases, teams joined, projects starred. Built from existing rows; only public projects count. |
| Following feed | `GET /public/feed` (signed in): the same entries for everyone you follow. Shown at `/feed` ("Following" in the hub nav when signed in). |
| Privacy | `show_presence`, `show_teams`, `show_starred` (default on). Off hides the online status and custom status, the team list (`/teams?member=` returns nothing), or the stars (`/projects?starred_by=` returns nothing, and stars leave the activity). Team pages still list members. |
| Reports | `POST /public/users/{username}/reports` (`spam impersonation harassment inappropriate other`; not yourself, one open report per profile, 10 a day). Moderators with `admin.users.update` handle them in **Admin → Profile reports** (`GET /admin/user-reports`, `POST /admin/user-reports/{id}`). |
| Checklist | Your own profile shows "Finish your profile" until avatar, bio, links, About, a project and a pin are done; hiding it is remembered in that browser. |
| Link previews | The hungernet.dev Worker (`apps/hungernet/worker.ts`, `src/preview.ts`) fills in `<title>`, description, Open Graph and Twitter tags for `/user/*`, `/project/*` and `/team/*`, from the public API with a 1.5 s limit. If the lookup fails, the generic page is served. |

## Badges

Pointing at a badge shows what it's for. Clicking it opens the whole description and the people who have it (`GET /public/badges/{key}?offset=&limit=`, up to 100 at a time). People with a private or disabled profile aren't listed or counted there.

| Kind | Who has it |
| --- | --- |
| Automatic | Decided by a condition in `AUTOMATIC` (`backend/app/services/badges.py`), for the profile and the list alike: **HungerNet staff** (superuser or `admin.access`), **Official creator** (member of a published, official, not-taken-down project), **Early member** (one of the first `EARLY_MEMBERS` = 50 accounts). They use the profile's accent colour. Their name, description, colour and icon can be changed in Admin, not who has them. |
| Made in Admin | Given by hand in **Admin → Badges** (`admin.badges.manage`; tables `badges` and `user_badges`). Each has a name, a description (up to 500 characters), a colour and an icon. Whoever gets one is told by the bell. |

`GET|POST /admin/badges`, `PUT|DELETE /admin/badges/{key}`, `GET|POST /admin/badges/{key}/holders`, `DELETE /admin/badges/{key}/holders/{user_id}` and `GET /admin/badges/{key}/candidates?q=` (people who don't have it yet). The key comes from the first name and stays. Making, changing, deleting, giving and taking are in the audit log.

A changed automatic badge has a row in `badges` under its own key; without one it looks as in `AUTOMATIC`, which is what **Reset** in the editor goes back to. A changed one no longer follows the code: if you change `EARLY_MEMBERS`, change its description in Admin too. `"color": null` means the profile's accent colour.

To add an icon, put it in `BADGE_ICONS` in both `backend/app/schemas/badge.py` and `packages/ui/src/ProfileBadge.tsx`; a test compares them.

## Profile background

The background fills the profile's **hero cover** (the banner behind the avatar and name). It was chosen over the card/side panel because it is already a decorative full-width surface, so an image or gradient reads as a banner without affecting text contrast elsewhere; a darkening overlay keeps the name legible.

- **Image**: `POST /users/me/profile-background` (raw PNG/JPEG/WebP/GIF bytes, ≤ 8 MB) uploads or replaces; `DELETE /users/me/profile-background` removes. Stored under `AVATAR_STORAGE_DIR/backgrounds/`, served from `/media/backgrounds/…`.
- **Gradient**: `PATCH /users/me {"profile_gradient": {"start": "#rrggbb", "end": "#rrggbb"}}`; send `null` to clear.
- Image and gradient are **mutually exclusive**: uploading an image clears the gradient; saving a gradient deletes the image.

Avatars use the same storage service (`app/services/media_service.py`, ≤ 5 MB, `avatars/`).

## Presence

Statuses, in Discord order and glyphs (`PresenceIndicator` in `@hungernet/ui`):

| Status | Glyph | Others see |
| --- | --- | --- |
| Online | green dot | Online (or Idle after inactivity) |
| Idle | yellow crescent | Idle |
| Do Not Disturb | red disc with bar | Do Not Disturb |
| Invisible ("Appear Offline") | grey ring | Offline |

The same glyph appears on the profile page avatar and on the header account menu (`AccountMenu` with `showPresence`), so presence looks identical everywhere.

Presence heartbeats are sent only by the platform apps (Account, Admin, the hub), which pass `presence` to `AuthProvider`. Product sites (Hunger SMP, OptiFine for Fabric, iFamished, Vigil) don't report presence: reading a marketing page shouldn't mark you online. Vigil's sign-in is on its website only; the Vigil app has no accounts. The custom status is shown in the profile menu and under the name on the profile page; it is hidden while the user appears offline.

### Custom status

Free text up to 128 characters including Unicode and emoji (e.g. `🚀 Working on HungerNet`) — one field, no separate emoji picker. `PUT /users/me/presence {"custom_status": "…"}`; `null` or blank clears it.

### Invisible durations

`PUT /users/me/presence {"status": "invisible", "invisible_minutes": 60|120|240|480}` or omit `invisible_minutes` for "until disabled". When the window passes, the next heartbeat or presence read restores **Online** automatically (`invisible_until` is cleared).

### Activity detection

The pre-existing signal — `sessions.last_seen_at`, bumped by authenticated requests — is kept and made reliable by a heartbeat:

- `AuthProvider` posts `POST /users/me/presence/heartbeat {"active": bool}` every 60 s while any signed-in HungerNet tab is open, and immediately when the user returns from inactivity.
- `active` is true when the tab is visible and there was input (pointer, key, wheel, touch, focus) within the last 5 minutes; that updates `users.last_active_at`.
- Effective presence (`app/services/presence_service.py`): offline unless a session was seen in the last 3 minutes; Invisible → offline; DND/Idle as chosen; Online becomes Idle after 10 minutes without activity.

Heartbeats have their own rate-limit bucket so they never consume the profile-mutation budget.
