"""Every email the platform sends, built from a few safe blocks.

A template turns a context dict into an :class:`EmailContent` (subject + blocks). The renderer
turns blocks into a table-based, inline-styled HTML body that holds up in mail clients, and a
plain-text body. All text is escaped; ``**bold**`` is the only markup.

Each template also carries a sample context, so the admin app can preview it.
"""

from __future__ import annotations

import html
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from app.core.config import APPLICATIONS, settings

# Branding --------------------------------------------------------------------------------------


@dataclass(frozen=True)
class Brand:
    name: str
    accent: str
    url: str


_PLATFORM = Brand("HungerNet", "#2563eb", APPLICATIONS["hungernet"].origin)
BRANDS: dict[str, Brand] = {
    "hungersmp": Brand("Hunger SMP", "#5b6cf0", APPLICATIONS["hungersmp"].origin),
    "ifamished": Brand("iFamished", "#0e9aa7", APPLICATIONS["ifamished"].origin),
    "optifineforfabric": Brand(
        "OptiFine for Fabric", "#c77a1c", APPLICATIONS["optifineforfabric"].origin
    ),
    "vigilclient": Brand("Vigil", "#4f6bff", APPLICATIONS["vigilclient"].origin),
}


def brand_for(app_id: str | None) -> Brand:
    return BRANDS.get(app_id or "", _PLATFORM)


def account_link(path: str) -> str:
    return f"{settings.account_url.rstrip('/')}/{path.lstrip('/')}"


# Blocks ----------------------------------------------------------------------------------------


@dataclass
class Heading:
    text: str


@dataclass
class Paragraph:
    text: str


@dataclass
class Button:
    label: str
    url: str


@dataclass
class Code:
    code: str


@dataclass
class Details:
    rows: list[tuple[str, str]]


@dataclass
class Note:
    text: str


@dataclass
class LinkFallback:
    url: str


@dataclass
class Item:
    """One of a list: a title that links somewhere, and a line below it."""

    title: str
    url: str
    text: str = ""


Block = Heading | Paragraph | Button | Code | Details | Note | LinkFallback | Item


@dataclass
class EmailContent:
    subject: str
    preheader: str
    blocks: list[Block]
    # Why the person got this, shown in the footer.
    reason: str = "You're receiving this because it's about your HungerNet account."


@dataclass
class Rendered:
    subject: str
    html: str
    text: str
    headers: dict[str, str] = field(default_factory=dict)


_BOLD = re.compile(r"\*\*(.+?)\*\*")
_FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"


def _inline(text: str) -> str:
    escaped = html.escape(text, quote=False)
    escaped = _BOLD.sub(r"<strong>\1</strong>", escaped)
    return escaped.replace("\n", "<br>")


def _plain(text: str) -> str:
    return _BOLD.sub(r"\1", text)


def _block_html(block: Block, brand: Brand) -> str:
    if isinstance(block, Heading):
        return (
            f'<h1 style="margin:0 0 16px;font-size:20px;line-height:28px;color:#18181b;'
            f'font-weight:650">{_inline(block.text)}</h1>'
        )
    if isinstance(block, Paragraph):
        return (
            f'<p style="margin:0 0 16px;font-size:15px;line-height:24px;color:#3f3f46">'
            f"{_inline(block.text)}</p>"
        )
    if isinstance(block, Button):
        url = html.escape(block.url, quote=True)
        return (
            '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px">'
            f'<tr><td style="border-radius:8px;background:{brand.accent}">'
            f'<a href="{url}" style="display:inline-block;padding:12px 22px;font-size:15px;'
            f"font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;"
            f'font-family:{_FONT}">{html.escape(block.label)}</a></td></tr></table>'
        )
    if isinstance(block, Code):
        return (
            '<p style="margin:8px 0 24px;font-size:30px;letter-spacing:8px;font-weight:700;'
            "color:#18181b;font-family:'SFMono-Regular',Consolas,'Liberation Mono',monospace\">"
            f"{html.escape(block.code)}</p>"
        )
    if isinstance(block, Details):
        rows = "".join(
            f'<tr><td style="padding:6px 16px 6px 0;font-size:13px;color:#71717a;'
            f'white-space:nowrap;vertical-align:top">{html.escape(label)}</td>'
            f'<td style="padding:6px 0;font-size:13px;color:#18181b">{_inline(value)}</td></tr>'
            for label, value in block.rows
        )
        return (
            '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px;'
            f'width:100%;border-top:1px solid #f4f4f5;border-bottom:1px solid #f4f4f5">{rows}'
            "</table>"
        )
    if isinstance(block, Item):
        below = f'<br><span style="color:#71717a">{_inline(block.text)}</span>'
        return (
            '<p style="margin:0 0 12px;font-size:14px;line-height:21px;color:#18181b">'
            f'<a href="{html.escape(block.url, quote=True)}" style="color:#18181b;'
            f'font-weight:600">{_inline(block.title)}</a>{below if block.text else ""}</p>'
        )
    if isinstance(block, Note):
        return (
            f'<p style="margin:0 0 12px;font-size:13px;line-height:20px;color:#71717a">'
            f"{_inline(block.text)}</p>"
        )
    url = html.escape(block.url, quote=True)
    return (
        '<p style="margin:0 0 16px;font-size:12px;line-height:18px;color:#71717a;'
        "word-break:break-all\">If the button doesn't work, paste this link into your browser:"
        f'<br><a href="{url}" style="color:#52525b">{html.escape(block.url)}</a></p>'
    )


def _block_text(block: Block) -> str:
    if isinstance(block, Heading):
        return _plain(block.text).upper()
    if isinstance(block, Paragraph | Note):
        return _plain(block.text)
    if isinstance(block, Button):
        return f"{block.label}: {block.url}"
    if isinstance(block, Item):
        below = f"\n{_plain(block.text)}" if block.text else ""
        return f"{_plain(block.title)}{below}\n{block.url}"
    if isinstance(block, Code):
        return f"    {block.code}"
    if isinstance(block, Details):
        return "\n".join(f"{label}: {_plain(value)}" for label, value in block.rows)
    return ""  # LinkFallback: the Button line already carries the URL


def render(content: EmailContent, *, brand: Brand, unsubscribe_url: str | None = None) -> Rendered:
    body = "".join(_block_html(block, brand) for block in content.blocks)
    footer_links = [
        f'<a href="{html.escape(_PLATFORM.url)}/privacy" style="color:#71717a">Privacy</a>',
        f'<a href="{html.escape(_PLATFORM.url)}/terms" style="color:#71717a">Terms</a>',
        f'<a href="{html.escape(account_link("notifications"))}" style="color:#71717a">'
        "Email settings</a>",
    ]
    if unsubscribe_url:
        footer_links.append(
            f'<a href="{html.escape(unsubscribe_url)}" style="color:#71717a">Unsubscribe</a>'
        )
    preheader = html.escape(content.preheader)
    dot = (
        "display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:8px;"
        f"background:{brand.accent}"
    )
    card = "background:#ffffff;border:1px solid #e4e4e7;border-radius:12px;padding:32px"
    document = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>{html.escape(content.subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:{_FONT}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">{preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5">
<tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 4px 16px;font-size:15px;font-weight:700;color:#18181b">
<span style="{dot}"></span>{html.escape(brand.name)}</td></tr>
<tr><td style="{card}">{body}</td></tr>
<tr><td style="padding:20px 4px 0;font-size:12px;line-height:18px;color:#71717a">
{html.escape(content.reason)}<br>{" &middot; ".join(footer_links)}</td></tr>
</table></td></tr></table></body></html>"""
    text_parts = [_block_text(block) for block in content.blocks]
    text = "\n\n".join(part for part in text_parts if part)
    text += f"\n\n--\n{content.reason}\nEmail settings: {account_link('notifications')}"
    if unsubscribe_url:
        text += f"\nUnsubscribe: {unsubscribe_url}"
    subject = " ".join(content.subject.split())[:255]  # one line, whatever names it contains
    return Rendered(subject=subject, html=document, text=text + "\n")


# Templates -------------------------------------------------------------------------------------


@dataclass(frozen=True)
class Template:
    key: str
    category: str
    description: str
    build: Callable[[dict[str, Any], Brand], EmailContent]
    sample: dict[str, Any]
    # What it's about, for people to turn off (``services/topics.py``). None: always sent.
    topic: str | None = None


def _hi(ctx: dict[str, Any]) -> Paragraph:
    return Paragraph(f"Hi {ctx.get('name') or 'there'},")


_NOT_YOU = "If this wasn't you, reset your password and check your sessions right away."


def _verify_email(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    url = ctx["url"]
    return EmailContent(
        subject=f"Confirm your email for {brand.name}",
        preheader="Confirm this address to finish setting up your account.",
        blocks=[
            Heading("Confirm your email address"),
            _hi(ctx),
            Paragraph(
                f"Confirm that **{ctx['email']}** is yours. It's where we'll send password "
                "resets and security notices."
            ),
            Button("Confirm email", url),
            LinkFallback(url),
            Note(
                f"The link expires in {ctx.get('expires_hours', 48)} hours. If you didn't "
                "create a HungerNet account, you can ignore this email."
            ),
        ],
        reason="You're receiving this because this address was used for a HungerNet account.",
    )


def _email_change_confirm(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    url = ctx["url"]
    return EmailContent(
        subject="Confirm your new email address",
        preheader="Confirm this address to switch your HungerNet account to it.",
        blocks=[
            Heading("Confirm your new email address"),
            _hi(ctx),
            Paragraph(
                f"You asked to use **{ctx['email']}** for your HungerNet account. Your account "
                "keeps its current address until you confirm."
            ),
            Button("Use this address", url),
            LinkFallback(url),
            Note(
                f"The link expires in {ctx.get('expires_hours', 48)} hours. If you didn't ask "
                "for this, ignore this email; nothing changes."
            ),
        ],
        reason="You're receiving this because this address was entered on a HungerNet account.",
    )


def _email_change_requested(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    return EmailContent(
        subject="Someone asked to change your account email",
        preheader="Your email address is about to change.",
        blocks=[
            Heading("Your email address is about to change"),
            _hi(ctx),
            Paragraph(
                f"Someone signed in to your account asked to change its email to "
                f"**{ctx['new_email']}**. It changes only once that address is confirmed."
            ),
            Paragraph(_NOT_YOU),
            Button("Review security", account_link("security")),
        ],
    )


def _email_changed(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    return EmailContent(
        subject="Your account email was changed",
        preheader="Your HungerNet account uses a new email address.",
        blocks=[
            Heading("Your email address was changed"),
            _hi(ctx),
            Paragraph(
                f"Your HungerNet account now uses **{ctx['new_email']}**. We won't send account "
                "email to this address anymore."
            ),
            Paragraph(_NOT_YOU),
        ],
    )


def _password_reset(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    url = ctx["url"]
    has_password = ctx.get("has_password", True)
    action = "Reset your password" if has_password else "Set a password"
    return EmailContent(
        subject=f"{action} for HungerNet",
        preheader=f"{action} with this link. It expires soon.",
        blocks=[
            Heading(action),
            _hi(ctx),
            Paragraph(
                "Someone asked to reset the password for your HungerNet account."
                if has_password
                else "Use this link to add a password to your HungerNet account. You can then "
                "sign in with it as well as your linked providers."
            ),
            Button(action, url),
            LinkFallback(url),
            Note(
                f"The link works once and expires in {ctx.get('expires_minutes', 60)} minutes. "
                "If you didn't ask for this, ignore this email; your password doesn't change."
            ),
        ],
    )


def _password_changed(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    how = {
        "reset": "reset with an emailed link",
        "set": "set for the first time",
    }.get(str(ctx.get("method")), "changed in your account settings")
    return EmailContent(
        subject="Your HungerNet password was changed",
        preheader="Your password was just changed.",
        blocks=[
            Heading("Your password was changed"),
            _hi(ctx),
            Paragraph(f"The password for your account was {how}. Other sessions were signed out."),
            Details([("When", str(ctx.get("when", "")))]),
            Paragraph("If this wasn't you, reset your password now and contact us."),
            Button("Reset password", account_link("forgot-password")),
        ],
    )


def _sudo_code(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    return EmailContent(
        subject=f"Your HungerNet confirmation code: {ctx['code']}",
        preheader="Use this code to confirm a sensitive action.",
        blocks=[
            Heading("Confirm it's you"),
            _hi(ctx),
            Paragraph("Enter this code to confirm a sensitive action on your account:"),
            Code(str(ctx["code"])),
            Note(
                f"It expires in {ctx.get('expires_minutes', 10)} minutes. Never share it. "
                "HungerNet staff will never ask for it."
            ),
            Note(_NOT_YOU),
        ],
    )


def _new_sign_in(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    return EmailContent(
        subject="New sign-in to your HungerNet account",
        preheader=f"A new sign-in from {ctx.get('device', 'a new device')}.",
        blocks=[
            Heading("New sign-in to your account"),
            _hi(ctx),
            Paragraph("Your account was just signed in to from a device we haven't seen before."),
            Details(
                [
                    ("When", str(ctx.get("when", ""))),
                    ("Device", str(ctx.get("device", "Unknown"))),
                    ("IP address", str(ctx.get("ip", "Unknown"))),
                    ("Signed in with", str(ctx.get("method", "Password"))),
                ]
            ),
            Paragraph(
                "If this was you, there's nothing to do. If not, sign that session out and "
                "change your password."
            ),
            Button("Review sessions", account_link("sessions")),
        ],
        reason="You're receiving this because sign-in alerts are on for your HungerNet account.",
    )


def _simple_security(subject: str, heading: str, body: str) -> Callable[..., EmailContent]:
    def build(ctx: dict[str, Any], brand: Brand) -> EmailContent:
        return EmailContent(
            subject=subject,
            preheader=heading,
            blocks=[
                Heading(heading),
                _hi(ctx),
                Paragraph(body.format(**ctx)),
                Paragraph(_NOT_YOU),
                Button("Review security", account_link("security")),
            ],
        )

    return build


def _account_deleted(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    return EmailContent(
        subject="Your HungerNet account was deleted",
        preheader="Your account and its data are gone.",
        blocks=[
            Heading("Your account was deleted"),
            _hi(ctx),
            Paragraph(
                f"The HungerNet account **@{ctx.get('username', '')}** was deleted, with "
                "the projects and teams it owned. This can't be undone."
            ),
            Paragraph("If you didn't do this, reply to this email or contact us right away."),
        ],
        reason="This is the last email we'll send about this account.",
    )


def _transfer_offered(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    blocks: list[Block] = [
        Heading(f"{ctx['from_name']} wants to give you a project"),
        _hi(ctx),
        Paragraph(
            f"**{ctx['from_name']}** offered you ownership of **{ctx['project']}**. Nothing "
            "changes unless you accept."
        ),
    ]
    if ctx.get("message"):
        blocks.append(Details([("Their note", str(ctx["message"]))]))
    blocks += [
        Button("Review the offer", ctx["url"]),
        Note(f"The offer lapses after {ctx.get('days', 14)} days."),
    ]
    return EmailContent(
        subject=f"{ctx['from_name']} offered you {ctx['project']}",
        preheader="Accept or decline the project transfer.",
        blocks=blocks,
        reason="You're receiving this because activity emails are on for your account.",
    )


def _transfer_answered(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    accepted = bool(ctx.get("accepted"))
    verb = "accepted" if accepted else "declined"
    return EmailContent(
        subject=f"{ctx['recipient']} {verb} {ctx['project']}",
        preheader=f"Your project transfer was {verb}.",
        blocks=[
            Heading(f"Transfer {verb}"),
            _hi(ctx),
            Paragraph(
                f"**{ctx['recipient']}** {verb} your offer of **{ctx['project']}**."
                + (" They own it now, and you stay on as a maintainer." if accepted else "")
            ),
            Button("Your projects", ctx["url"]),
        ],
        reason="You're receiving this because activity emails are on for your account.",
    )


def _team_invitation(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    role = "an admin" if ctx.get("role") == "admin" else "a member"
    return EmailContent(
        subject=f"{ctx['invited_by']} invited you to {ctx['team']}",
        preheader="Accept or decline the invitation.",
        blocks=[
            Heading(f"Join {ctx['team']}?"),
            _hi(ctx),
            Paragraph(
                f"**{ctx['invited_by']}** invited you to the team **{ctx['team']}** as {role}. "
                "You only join if you accept."
            ),
            Button("Review the invitation", ctx["url"]),
            Note(f"The invitation lapses after {ctx.get('days', 14)} days."),
        ],
        reason="You're receiving this because activity emails are on for your account.",
    )


def _project_invitation(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    return EmailContent(
        subject=f"{ctx['invited_by']} invited you to maintain {ctx['project']}",
        preheader="Accept or decline the invitation.",
        blocks=[
            Heading(f"Help maintain {ctx['project']}?"),
            _hi(ctx),
            Paragraph(
                f"**{ctx['invited_by']}** invited you to maintain **{ctx['project']}**. You could "
                "edit it and publish releases, and you'd be listed as a maintainer. Nothing "
                "changes unless you accept."
            ),
            Button("Review the invitation", ctx["url"]),
            Note(f"The invitation lapses after {ctx.get('days', 14)} days."),
        ],
        reason="You're receiving this because activity emails are on for your account.",
    )


_CHANNELS = {"beta": "a beta", "alpha": "an alpha"}


def _project_release(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    more = int(ctx.get("more") or 0)
    also = f" and {more} more {'release' if more == 1 else 'releases'}" if more else ""
    channel = _CHANNELS.get(str(ctx.get("channel")))
    early = f", {channel}" + ("," if also else "") if channel else ""
    blocks: list[Block] = [
        Heading(f"{ctx['project']} {ctx['version']}"),
        _hi(ctx),
        Paragraph(f"**{ctx['project']}** published **{ctx['version']}**{early}{also}."),
    ]
    details = [("Title", ctx.get("title")), ("What's new", ctx.get("notes"))]
    rows = [(label, str(value)) for label, value in details if value]
    if rows:
        blocks.append(Details(rows))
    blocks.append(Button("See the release", ctx["url"]))
    blocks.append(
        Note(
            "Email settings has daily and weekly summaries instead, and can leave out betas "
            "and alphas."
        )
    )
    return EmailContent(
        subject=f"{ctx['project']} {ctx['version']} is out",
        preheader=str(ctx.get("title") or ctx.get("notes") or "A project you watch has news."),
        blocks=blocks,
        reason=f"You're receiving this because you watch {ctx['project']} on HungerNet.",
    )


def _release_digest(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    projects: list[dict[str, Any]] = ctx["projects"]
    count = int(ctx["count"])
    kind, period = ("weekly", "week") if ctx.get("cadence") == "weekly" else ("daily", "day")
    releases = f"{count} new {'release' if count == 1 else 'releases'}"
    names = [str(project["project"]) for project in projects]
    listed = ", ".join(names[:3]) + (f" and {len(names) - 3} more" if len(names) > 3 else "")
    blocks: list[Block] = [
        Heading(f"Your {kind} summary"),
        _hi(ctx),
        Paragraph(f"Projects you watch had **{releases}** in the last {period}."),
    ]
    for project in projects:
        lines = []
        for release in project["releases"]:
            line = f"**{release['version']}**"
            if release.get("channel") in _CHANNELS:
                line += f" ({release['channel']})"
            if release.get("title"):
                line += f": {release['title']}"
            lines.append(line)
        if project.get("more"):
            lines.append(f"and {project['more']} more")
        # One release: its own page. Several: the list of them.
        only = len(project["releases"]) == 1
        url = project["releases"][0]["url"] if only else project["url"]
        blocks.append(Item(str(project["project"]), str(url), "\n".join(lines)))
    if ctx.get("more"):
        blocks.append(Note(f"And releases of {ctx['more']} more projects."))
    return EmailContent(
        subject=f"{releases}: {listed}",
        preheader=f"What's new in the projects you watch, from the last {period}.",
        blocks=blocks,
        reason=f"You're receiving this because you asked for a {kind} summary of releases of "
        "projects you watch on HungerNet.",
    )


_ACTIVITY = "You're receiving this because you turned these emails on for your account."


def _followed_project(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    blocks: list[Block] = [
        Heading(f"{ctx['by']} published {ctx['project']}"),
        _hi(ctx),
        Paragraph(f"**{ctx['by']}**, who you follow, published **{ctx['project']}**."),
    ]
    if ctx.get("summary"):
        blocks.append(Details([("About it", str(ctx["summary"]))]))
    blocks.append(Button("See the project", ctx["url"]))
    return EmailContent(
        subject=f"{ctx['by']} published {ctx['project']}",
        preheader=str(ctx.get("summary") or "A new project by someone you follow."),
        blocks=blocks,
        reason=_ACTIVITY,
    )


def _new_follower(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    return EmailContent(
        subject=f"{ctx['by']} follows you",
        preheader="You have a new follower on HungerNet.",
        blocks=[
            Heading("You have a new follower"),
            _hi(ctx),
            Paragraph(f"**{ctx['by']}** (@{ctx['username']}) follows you on HungerNet now."),
            Button("See their profile", ctx["url"]),
        ],
        reason=_ACTIVITY,
    )


def _badge_received(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    return EmailContent(
        subject=f"You got a badge: {ctx['badge']}",
        preheader=str(ctx.get("description") or "It's on your profile now."),
        blocks=[
            Heading(f"You got a badge: {ctx['badge']}"),
            _hi(ctx),
            Paragraph(str(ctx.get("description") or "It's on your profile now.")),
            Button("See your profile", ctx["url"]),
        ],
        reason=_ACTIVITY,
    )


def _minecraft_news(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    titles = [str(title) for title in ctx["titles"]]
    more = f" and {len(titles) - 1} more" if len(titles) > 1 else ""
    blocks: list[Block] = [
        Heading(titles[0] if len(titles) == 1 else f"News about {ctx['player']}"),
        _hi(ctx),
        Paragraph("\n".join(f"**{title}**" for title in titles)),
        Paragraph(str(ctx["body"])),
    ]
    if ctx.get("url"):
        blocks.append(Button("See the player page", ctx["url"]))
    return EmailContent(
        subject=f"{titles[0]}{more}",
        preheader=str(ctx["body"]),
        blocks=blocks,
        reason=_ACTIVITY,
    )


_HUNGERAPI = "You're receiving this because emails about HungerAPI are on."


def _hungerapi_request(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    rows = [
        ("For", str(ctx["title"])),
        ("Scopes", str(ctx["scopes"])),
        ("Lifetime", str(ctx["lifetime"])),
    ]
    if ctx.get("why"):
        rows.append(("Reason", str(ctx["why"])))
    return EmailContent(
        subject=f"{ctx['by']} asks for a HungerAPI token",
        preheader=str(ctx["title"]),
        blocks=[
            Heading("Someone asks for a HungerAPI token"),
            _hi(ctx),
            Paragraph(f"**{ctx['by']}** (@{ctx['username']}) wants to use HungerAPI."),
            Details(rows),
            Button("Look at the request", ctx["url"]),
        ],
        reason="You're receiving this because you can decide about HungerAPI requests.",
    )


def _hungerapi_decided(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    title = ctx["title"]
    if not ctx["approved"]:
        blocks: list[Block] = [
            Heading("Your HungerAPI request was denied"),
            _hi(ctx),
            Paragraph(f"We looked at your request for **{title}** and can't give you a token."),
        ]
        if ctx.get("note"):
            blocks.append(Details([("Their note", str(ctx["note"]))]))
        blocks.append(Button("Your requests", ctx["url"]))
        return EmailContent(
            subject=f"Your HungerAPI request “{title}” was denied",
            preheader=str(ctx.get("note") or "About your request."),
            blocks=blocks,
            reason=_HUNGERAPI,
        )
    text = f"Your token for **{title}** is ready. Collect it by {ctx['until']}."
    if ctx.get("changed"):
        text += " It's not quite what you asked for, so have a look at what it can do."
    rows = [("Scopes", str(ctx["scopes"])), ("Lifetime", str(ctx["lifetime"]))]
    if ctx.get("note"):
        rows.append(("Their note", str(ctx["note"])))
    return EmailContent(
        subject=f"Your HungerAPI token “{title}” is ready",
        preheader=f"Collect it by {ctx['until']}.",
        blocks=[
            Heading("Your HungerAPI token is ready"),
            _hi(ctx),
            Paragraph(text),
            Details(rows),
            Button("Collect the token", ctx["url"]),
            Note("The token's secret is shown once, when you collect it. We never email it."),
        ],
        reason=_HUNGERAPI,
    )


def _hungerapi_ended(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    blocks: list[Block] = [
        Heading("Your HungerAPI token was revoked"),
        _hi(ctx),
        Paragraph(f"The token **{ctx['title']}** doesn't work any more."),
    ]
    if ctx.get("note"):
        blocks.append(Details([("Why", str(ctx["note"]))]))
    blocks.append(Button("Your tokens", ctx["url"]))
    return EmailContent(
        subject=f"Your HungerAPI token “{ctx['title']}” was revoked",
        preheader=str(ctx.get("note") or "It doesn't work any more."),
        blocks=blocks,
        reason=_HUNGERAPI,
    )


def _hungerapi_expiring(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    return EmailContent(
        subject=f"Your HungerAPI token “{ctx['title']}” expires on {ctx['day']}",
        preheader="Ask for a new one if you still need it.",
        blocks=[
            Heading("Your HungerAPI token expires soon"),
            _hi(ctx),
            Paragraph(
                f"The token **{ctx['title']}** stops working on **{ctx['day']}**. If you still "
                "need it, ask for a new one before then: Ask again fills in the same request."
            ),
            Button("Your tokens", ctx["url"]),
        ],
        reason=_HUNGERAPI,
    )


def _listing_decided(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    project = ctx["project"]
    title, text = {
        "approved": (
            f"{project} is in the directory",
            f"A moderator added **{project}** to the official HungerNet directory.",
        ),
        "declined": (
            f"{project} wasn't added to the directory",
            f"A moderator looked at **{project}** and didn't add it to the official directory "
            "this time. It stays on your profile, and you can ask again.",
        ),
        "removed": (
            f"{project} left the directory",
            f"A moderator took **{project}** out of the official directory. It stays on your "
            "profile.",
        ),
    }[str(ctx["decision"])]
    blocks: list[Block] = [Heading(title), _hi(ctx), Paragraph(text)]
    if ctx.get("note"):
        blocks.append(Details([("Their note", str(ctx["note"]))]))
    blocks.append(Button("Open the project", ctx["url"]))
    return EmailContent(
        subject=title,
        preheader=str(ctx.get("note") or "About your directory listing."),
        blocks=blocks,
        reason="You're receiving this because emails about your projects are on.",
    )


def _project_takedown(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    project = ctx["project"]
    if ctx.get("restored"):
        return EmailContent(
            subject=f"{project} is back",
            preheader="A moderator restored your project.",
            blocks=[
                Heading(f"{project} is back"),
                _hi(ctx),
                Paragraph(f"A moderator restored **{project}**. People can see it again."),
                Button("Open the project", ctx["url"]),
            ],
        )
    return EmailContent(
        subject=f"{project} was taken down",
        preheader="A moderator hid your project.",
        blocks=[
            Heading(f"{project} was taken down"),
            _hi(ctx),
            Paragraph(
                f"A moderator hid **{project}** from everyone but its editors. You can still "
                "edit it, and ask on the HungerNet Discord once it's fixed."
            ),
            Details([("Reason", str(ctx.get("reason") or "It breaks the HungerNet rules."))]),
            Button("Open the editor", ctx["url"]),
        ],
    )


def _admin_message(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    paragraphs = [p.strip() for p in str(ctx.get("body", "")).split("\n\n") if p.strip()]
    return EmailContent(
        subject=str(ctx.get("subject") or f"A message from {brand.name}"),
        preheader=paragraphs[0][:120] if paragraphs else "",
        blocks=[
            _hi(ctx),
            *[Paragraph(p) for p in paragraphs],
            Note(f"Sent by {ctx.get('sender', 'the HungerNet team')}."),
        ],
        reason="You're receiving this because a HungerNet administrator wrote to you.",
    )


def _error_alert(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    label = "Error came back" if ctx.get("regression") else "New error"
    return EmailContent(
        subject=f"[HungerNet] {label}: {str(ctx['kind'])[:80]}",
        preheader=str(ctx.get("message", ""))[:120],
        blocks=[
            Heading(label),
            Paragraph(f"**{ctx['kind']}**: {ctx.get('message', '')}"),
            Details(
                [
                    ("Source", str(ctx.get("source", ""))),
                    ("Where", str(ctx.get("location") or "unknown")),
                    ("Seen", f"{ctx.get('count', 1)} time(s)"),
                ]
            ),
            Button("Open in admin", ctx["url"]),
        ],
        reason="You're receiving this because you're on the error alert list.",
    )


def _backup_failed(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    return EmailContent(
        subject="[HungerNet] Backup failed",
        preheader=str(ctx.get("error", ""))[:120],
        blocks=[
            Heading("A backup failed"),
            Paragraph("The scheduled backup didn't finish:"),
            Details([("When", str(ctx.get("when", ""))), ("Error", str(ctx.get("error", "")))]),
            Button("Open backups", ctx["url"]),
        ],
        reason="You're receiving this because you're on the error alert list.",
    )


def _test_message(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    return EmailContent(
        subject=f"Test email from {brand.name}",
        preheader="Email delivery works.",
        blocks=[
            Heading("Email delivery works"),
            Paragraph(
                f"This test was sent from **{ctx.get('sender', '')}** through "
                f"**{ctx.get('transport', '')}**."
            ),
            Details(
                [
                    ("Requested by", str(ctx.get("requested_by", ""))),
                    ("When", str(ctx.get("when", ""))),
                ]
            ),
        ],
        reason="You're receiving this because an administrator sent a test message.",
    )


_SAMPLE_URL = "https://account.hungernet.dev/example#token=sample"
TEMPLATES: dict[str, Template] = {
    template.key: template
    for template in [
        Template(
            "project_release",
            "releases",
            "A watched project published a release",
            _project_release,
            {
                "name": "Alex",
                "project": "Vigil",
                "version": "2.1.0",
                "title": "Faster startup",
                "more": 0,
                "channel": "release",
                "notes": "Starts twice as fast · Fixes a crash when changing worlds",
                "url": "https://hungernet.dev/project/vigil/releases/2.1.0",
            },
            "releases",
        ),
        Template(
            "release_digest",
            "releases",
            "The daily or weekly summary of releases",
            _release_digest,
            {
                "name": "Alex",
                "cadence": "weekly",
                "count": 3,
                "projects": [
                    {
                        "project": "Vigil",
                        "url": "https://hungernet.dev/project/vigil/releases",
                        "releases": [
                            {
                                "version": "2.2.0",
                                "channel": "beta",
                                "title": "New menus",
                                "url": "https://hungernet.dev/project/vigil/releases/2.2.0",
                            },
                            {
                                "version": "2.1.0",
                                "channel": "release",
                                "title": "Faster startup",
                                "url": "https://hungernet.dev/project/vigil/releases/2.1.0",
                            },
                        ],
                    },
                    {
                        "project": "Lumen",
                        "url": "https://hungernet.dev/project/lumen/releases",
                        "releases": [
                            {
                                "version": "1.4.1",
                                "channel": "release",
                                "title": None,
                                "url": "https://hungernet.dev/project/lumen/releases/1.4.1",
                            }
                        ],
                    },
                ],
            },
            "releases",
        ),
        Template(
            "followed_project",
            "activity",
            "Someone you follow published a project",
            _followed_project,
            {
                "name": "Alex",
                "by": "Sam",
                "project": "Lumen",
                "summary": "Softer light for dark caves.",
                "url": "https://hungernet.dev/user/sam/lumen",
            },
            "followed_projects",
        ),
        Template(
            "new_follower",
            "activity",
            "Someone follows you",
            _new_follower,
            {
                "name": "Alex",
                "by": "Sam",
                "username": "sam",
                "url": "https://hungernet.dev/user/sam",
            },
            "followers",
        ),
        Template(
            "badge_received",
            "activity",
            "You got a badge",
            _badge_received,
            {
                "name": "Alex",
                "badge": "Bug hunter",
                "description": "Found and reported a bug.",
                "url": "https://hungernet.dev/user/alex",
            },
            "badges",
        ),
        Template(
            "minecraft_news",
            "activity",
            "A linked player reached a milestone or won",
            _minecraft_news,
            {
                "name": "Alex",
                "player": "AlexPlays",
                "titles": ["AlexPlays reached 100 hours played"],
                "body": "On Hunger SMP.",
                "url": "https://hungersmp.com/player/AlexPlays",
            },
            "minecraft",
        ),
        Template(
            "hungerapi_request",
            "activity",
            "Someone asks for a HungerAPI token (to reviewers)",
            _hungerapi_request,
            {
                "name": "Sam",
                "by": "Alex",
                "username": "alex",
                "title": "Discord status bot",
                "scopes": "Status, Player list, Game events",
                "lifetime": "365 days",
                "why": "Shows who's online in our Discord server.",
                "url": "https://admin.hungernet.dev/hungersmp/requests",
            },
            "hungerapi",
        ),
        Template(
            "hungerapi_decided",
            "activity",
            "A HungerAPI request was approved or denied",
            _hungerapi_decided,
            {
                "name": "Alex",
                "approved": True,
                "changed": True,
                "title": "Discord status bot",
                "note": "Have fun! We left out the chat.",
                "scopes": "Status, Player list, Game events",
                "lifetime": "365 days",
                "until": "20 January 2027",
                "url": "https://account.hungernet.dev/hungerapi",
            },
            "hungerapi",
        ),
        Template(
            "hungerapi_ended",
            "activity",
            "A HungerAPI token was revoked",
            _hungerapi_ended,
            {
                "name": "Alex",
                "title": "Discord status bot",
                "note": "Its secret was in a public repository.",
                "url": "https://account.hungernet.dev/hungerapi",
            },
            "hungerapi",
        ),
        Template(
            "hungerapi_expiring",
            "activity",
            "A HungerAPI token expires soon",
            _hungerapi_expiring,
            {
                "name": "Alex",
                "title": "Discord status bot",
                "day": "20 January 2027",
                "url": "https://account.hungernet.dev/hungerapi",
            },
            "hungerapi",
        ),
        Template(
            "listing_decided",
            "activity",
            "A moderator decided about a directory listing",
            _listing_decided,
            {
                "name": "Alex",
                "project": "Lumen",
                "decision": "declined",
                "note": "The page needs a description first.",
                "url": "https://hungernet.dev/project/lumen/edit",
            },
            "listing",
        ),
        Template(
            "project_takedown",
            "account",
            "A project was taken down or restored",
            _project_takedown,
            {
                "name": "Alex",
                "project": "Lumen",
                "reason": "The download contains someone else's work.",
                "url": "https://hungernet.dev/project/lumen/edit",
            },
        ),
        Template(
            "passkey_added",
            "security",
            "A passkey was added",
            _simple_security(
                "A passkey was added to your account",
                "New passkey",
                "The passkey **{passkey}** can now sign in to your account.",
            ),
            {"name": "Alex", "passkey": "Chrome on Windows"},
        ),
        Template(
            "passkey_removed",
            "security",
            "A passkey was removed",
            _simple_security(
                "A passkey was removed from your account",
                "Passkey removed",
                "The passkey **{passkey}** can no longer sign in to your account.",
            ),
            {"name": "Alex", "passkey": "Chrome on Windows"},
        ),
        Template(
            "verify_email",
            "security",
            "Confirms the address on a new account",
            _verify_email,
            {"name": "Alex", "email": "alex@example.com", "url": _SAMPLE_URL},
        ),
        Template(
            "email_change_confirm",
            "security",
            "Sent to a new address before switching",
            _email_change_confirm,
            {"name": "Alex", "email": "new@example.com", "url": _SAMPLE_URL},
        ),
        Template(
            "email_change_requested",
            "security",
            "Warns the old address about a change",
            _email_change_requested,
            {"name": "Alex", "new_email": "n•••@example.com"},
        ),
        Template(
            "email_changed",
            "security",
            "Tells the old address the change happened",
            _email_changed,
            {"name": "Alex", "new_email": "n•••@example.com"},
        ),
        Template(
            "password_reset",
            "security",
            "Password reset (or set-password) link",
            _password_reset,
            {"name": "Alex", "url": _SAMPLE_URL, "has_password": True},
        ),
        Template(
            "password_changed",
            "security",
            "Password was changed, reset or set",
            _password_changed,
            {"name": "Alex", "when": "21 Dec 2026, 14:02 UTC"},
        ),
        Template(
            "sudo_code",
            "security",
            "Six-digit code that confirms a sensitive action",
            _sudo_code,
            {"name": "Alex", "code": "482913"},
        ),
        Template(
            "new_sign_in",
            "sign_in",
            "A sign-in from a device not seen before",
            _new_sign_in,
            {
                "name": "Alex",
                "when": "21 Dec 2026, 14:02 UTC",
                "device": "Firefox on Windows",
                "ip": "203.0.113.7",
                "method": "Password",
            },
            "sign_in",
        ),
        Template(
            "mfa_enabled",
            "security",
            "Two-factor authentication turned on",
            _simple_security(
                "Two-factor authentication is on",
                "Two-factor authentication is on",
                "Your account now asks for an authenticator code at sign-in. "
                "Keep your recovery codes somewhere safe.",
            ),
            {"name": "Alex"},
        ),
        Template(
            "mfa_disabled",
            "security",
            "Two-factor authentication turned off",
            _simple_security(
                "Two-factor authentication was turned off",
                "Two-factor authentication is off",
                "Your account no longer asks for an authenticator code.",
            ),
            {"name": "Alex"},
        ),
        Template(
            "recovery_codes_generated",
            "security",
            "New recovery codes were created",
            _simple_security(
                "New recovery codes for your account",
                "You have new recovery codes",
                "New recovery codes were created. The old ones stopped working.",
            ),
            {"name": "Alex"},
        ),
        Template(
            "recovery_code_used",
            "security",
            "A recovery code was used",
            _simple_security(
                "A recovery code was used on your account",
                "A recovery code was used",
                "A recovery code was used to confirm your identity. You have {remaining} left.",
            ),
            {"name": "Alex", "remaining": 9},
        ),
        Template(
            "identity_linked",
            "security",
            "A sign-in provider was linked",
            _simple_security(
                "A sign-in provider was linked",
                "New way to sign in",
                "{provider} can now sign in to your account.",
            ),
            {"name": "Alex", "provider": "GitHub"},
        ),
        Template(
            "identity_unlinked",
            "security",
            "A sign-in provider was removed",
            _simple_security(
                "A sign-in provider was removed",
                "Sign-in provider removed",
                "{provider} can no longer sign in to your account.",
            ),
            {"name": "Alex", "provider": "GitHub"},
        ),
        Template(
            "data_exported",
            "security",
            "Someone downloaded the account's data",
            _simple_security(
                "Your HungerNet data was downloaded",
                "Your data was downloaded",
                "A copy of your account data was downloaded.",
            ),
            {"name": "Alex"},
        ),
        Template(
            "account_deleted",
            "security",
            "Confirms an account was deleted",
            _account_deleted,
            {"name": "Alex", "username": "alex"},
        ),
        Template(
            "project_transfer_offered",
            "activity",
            "Someone offers you a project",
            _transfer_offered,
            {
                "name": "Alex",
                "from_name": "Sam",
                "project": "Lumen",
                "url": "https://hungernet.dev/me/projects",
                "message": "You've been running it anyway!",
            },
            "offers",
        ),
        Template(
            "project_transfer_answered",
            "activity",
            "Your transfer offer was answered",
            _transfer_answered,
            {
                "name": "Sam",
                "recipient": "Alex",
                "project": "Lumen",
                "accepted": True,
                "url": "https://hungernet.dev/me/projects",
            },
            "offers",
        ),
        Template(
            "team_invitation",
            "activity",
            "Someone invites you to a team",
            _team_invitation,
            {
                "name": "Alex",
                "team": "Night Shift",
                "invited_by": "Sam",
                "role": "member",
                "url": "https://hungernet.dev/me/teams",
            },
            "teams",
        ),
        Template(
            "project_invitation",
            "activity",
            "Someone invites you to maintain a project",
            _project_invitation,
            {
                "name": "Alex",
                "project": "Lumen",
                "invited_by": "Sam",
                "url": "https://hungernet.dev/me/projects",
            },
            "offers",
        ),
        Template(
            "admin_message",
            "account",
            "A message written in the admin app",
            _admin_message,
            {
                "name": "Alex",
                "subject": "About your project",
                "body": "Thanks for the report.\n\nWe've fixed it.",
                "sender": "Sam (HungerNet)",
            },
        ),
        Template(
            "error_alert",
            "system",
            "Alert about a new or returning error",
            _error_alert,
            {
                "kind": "ValueError",
                "message": "Stored secret could not be decrypted",
                "source": "api",
                "location": "GET /api/v1/...",
                "count": 3,
                "url": "https://admin.hungernet.dev/errors",
            },
        ),
        Template(
            "backup_failed",
            "system",
            "Alert about a failed backup",
            _backup_failed,
            {
                "when": "21 Dec 2026, 03:00 UTC",
                "error": "Upload failed",
                "url": "https://admin.hungernet.dev/backups",
            },
        ),
        Template(
            "test_message",
            "test",
            "Test message from the admin app",
            _test_message,
            {
                "sender": "HungerNet <noreply@hungernet.dev>",
                "transport": "Cloudflare",
                "requested_by": "@sam",
                "when": "21 Dec 2026, 14:02 UTC",
            },
        ),
    ]
}


def render_template(
    key: str,
    context: dict[str, Any],
    *,
    app_id: str | None = None,
    unsubscribe_url: str | None = None,
) -> Rendered:
    template = TEMPLATES[key]
    brand = brand_for(app_id)
    return render(template.build(context, brand), brand=brand, unsubscribe_url=unsubscribe_url)
