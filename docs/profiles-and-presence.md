# Profiles, customization, and presence

## Public profile

`https://<hungernet>/user/{username}` (see [routing.md](routing.md)) renders `GET /public/users/{username}`: display name, username, avatar, bio, role badges, presence, custom status, and the profile background. Private or disabled profiles return 404.

Editing happens in **Account → Profile** (`/profile`, the "Settings" entry of the profile menu).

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
