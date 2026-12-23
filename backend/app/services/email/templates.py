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


Block = Heading | Paragraph | Button | Code | Details | Note | LinkFallback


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


def _team_member_added(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    return EmailContent(
        subject=f"You were added to {ctx['team']}",
        preheader=f"{ctx['added_by']} added you to a team.",
        blocks=[
            Heading(f"You're in {ctx['team']}"),
            _hi(ctx),
            Paragraph(
                f"**{ctx['added_by']}** added you to **{ctx['team']}** as "
                f"{ctx.get('role', 'member')}."
            ),
            Button("Open the team", ctx["url"]),
        ],
        reason="You're receiving this because activity emails are on for your account.",
    )


def _project_release(ctx: dict[str, Any], brand: Brand) -> EmailContent:
    more = int(ctx.get("more") or 0)
    also = f" and {more} more {'release' if more == 1 else 'releases'}" if more else ""
    blocks: list[Block] = [
        Heading(f"{ctx['project']} {ctx['version']}"),
        _hi(ctx),
        Paragraph(f"**{ctx['project']}** published **{ctx['version']}**{also}."),
    ]
    details = [("Title", ctx.get("title")), ("What's new", ctx.get("notes"))]
    rows = [(label, str(value)) for label, value in details if value]
    if rows:
        blocks.append(Details(rows))
    blocks.append(Button("See the release", ctx["url"]))
    return EmailContent(
        subject=f"{ctx['project']} {ctx['version']} is out",
        preheader=str(ctx.get("title") or ctx.get("notes") or "A project you watch has news."),
        blocks=blocks,
        reason=f"You're receiving this because you watch {ctx['project']} on HungerNet.",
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
                "notes": "Starts twice as fast · Fixes a crash when changing worlds",
                "url": "https://hungernet.dev/project/vigil",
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
        ),
        Template(
            "team_member_added",
            "activity",
            "You were added to a team",
            _team_member_added,
            {
                "name": "Alex",
                "team": "Night Shift",
                "added_by": "Sam",
                "role": "member",
                "url": "https://hungernet.dev/team/night-shift",
            },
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
