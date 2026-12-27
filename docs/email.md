# Email

The API sends its own mail: address confirmations, password resets, six-digit codes, security notices, new sign-in alerts and messages from staff. Connections, senders and settings live in the database and are managed in **Admin → Email**. There are no credentials in environment variables.

## Setting it up

1. **Cloudflare:** Email Sending has to be available on the account, with the sending domain on Cloudflare DNS. On the Workers Free plan it only delivers to addresses you verified under Email Routing yourself. Writing to members needs the Workers Paid plan, or another provider as an *SMTP server* connection.
2. **Make a token** with the permission *Email Sending: Edit*. That goes in an Account policy. To add domains and repair their DNS records from the admin app, add a second, Zone policy with *Zone: Read* and *DNS: Edit* for those domains; without it, the admin app says that the token can't see any zones. Account tokens (`cfat_…`) and user tokens (`cfut_…`) both work.
3. **Admin → Email → Connections → Add connection.** Paste the token. The app checks it, finds the account and saves it encrypted. Any other provider works as an *SMTP server* connection (host, port, encryption, username, password).
4. **Open the connection → Domains.** Add the domains or subdomains to send from. Cloudflare's DNS records are shown and can be repaired there.
5. **Senders → Add sender,** for example `no-reply@hungernet.dev`, then **Send a test** from its menu.

Password resets appear on the sign-in page as soon as an enabled sender exists.

## How a message is sent

`queue_email` (`backend/app/services/email/service.py`) renders a template, picks a sender and stores the message in `email_messages` with its body encrypted. It goes out only if the surrounding database transaction commits. A worker in the API process delivers it. The body is erased once the message is sent or given up on.

- **Which sender:** each sender can be limited to some apps (Hunger SMP, Vigil…) and some kinds of mail. The most specific enabled match wins, then the default sender. That is how each site can write from its own domain.
- **Cloudflare delivery:** SMTP (`smtp.mx.cloudflare.net:465`) or the REST API, chosen per connection. With fallback on, the other one is tried if the first can't be reached at all.
- **Retries:** after 30 seconds, 2 minutes, 10 minutes, 30 minutes, 2 hours and 6 hours. Permanent refusals aren't retried, and expired links and codes are dropped.
- **Blocked addresses:** a mail server's permanent "no such mailbox" blocks the address. Staff can block and unblock in Admin → Email → Blocked. Cloudflare's own list is on the connection's page.
- **Flood limit:** a number of messages per address per hour (Settings). Security mail is counted per account, apart from the rest, so other mail can't hold it back.

Mail goes only to confirmed addresses. The exceptions are the confirmation itself and password resets, which never contain text typed by a user.

## What people control

Account → **Notifications** has a switch for email, and one for the bell, for each topic:

| Topic | Tells about | Email at first | Bell at first |
| --- | --- | --- | --- |
| `releases` | New releases of watched projects | on, for each release | on |
| `followed_projects` | The first time someone you follow publishes a project | off | on |
| `followers` | New followers (a person counts once a week) | off | on |
| `listing` | A moderator's decision about a place in the directory | on | on |
| `offers` | Being offered a project or invited to maintain one, and the answers to yours | on | on |
| `teams` | Being invited to a team, and the answers to your invitations | on | on |
| `badges` | Getting a badge | off | on |
| `minecraft` | A linked player's milestones and wins | off | on |
| `hungerapi` | The answer to a request for a token, and a token that ends; new requests, for those who answer them | on | on |
| `sign_in` | Sign-ins from a new device | on | not shown |

Emails about **releases** come for each release, or in a daily or weekly summary, for all versions or only stable ones, and each watched project can differ ([projects.md](projects.md#watching-and-notifications)).

- The topics, their defaults and everything that reads someone's choices are in `services/topics.py`. A template names its topic; one without a topic is always sent. For a new topic, add it there, to `TOPICS` in the account app's `NotificationsPage.tsx`, and to `LABELS` in `UnsubscribePage.tsx`.
- `GET`/`PUT /users/me/notification-preferences` reads and changes them. Only what someone changed is stored (`users.email_preferences`, `users.notification_preferences`).
- Optional emails carry a one-click unsubscribe link that turns their topic off. Links in older emails about "activity" turn off offers and teams, which it was split into.
- Security notices, messages from staff, and takedowns of someone's project can't be turned off.

## Permissions

| Node | Allows |
| --- | --- |
| `admin.email.read` | See the overview, outbox, senders, templates and blocked addresses |
| `admin.email.manage` | Change connections, domains, senders, settings and blocked addresses |
| `admin.email.send` | Write to people (Compose) |

Changes need [Sudo Mode](sudo-mode.md) and are written to the audit log. The outbox shows who was written to, when and the subject, never the body: it can hold sign-in links.

## Adding a template

Add it to `TEMPLATES` in `backend/app/services/email/templates.py` with sample values, then call `queue_email(db, template=…, …)`, usually through a function in `services/notifications.py`. It shows up in Admin → Email → Templates by itself.

## Development

Set `EMAIL_DEV_DROP_DIR` to write messages to a folder (`.eml` and `.json`) without sending them. `.env.example` does this. `EMAIL_ENABLED=false` turns email off entirely.
