"""What people can be told about, and how each of them wants to hear about it.

A topic reaches someone by email, on the site (the bell), or both. What a person changed is in
``users.email_preferences`` (topic -> on or off) and ``users.notification_preferences``; anything
missing means the default here. Security notices and messages from a moderator have no topic:
they are always sent.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from app.db.models import ProjectWatch, User

ReleaseEmails = Literal["instant", "daily", "weekly"]
ReleaseVersions = Literal["all", "stable"]


@dataclass(frozen=True)
class Topic:
    # On or off until someone changes it; None where it isn't offered.
    email: bool | None
    site: bool | None
    # The switch it was part of before, whose setting still counts.
    was: str | None = None


TOPICS: dict[str, Topic] = {
    "releases": Topic(email=True, site=True),
    "followed_projects": Topic(email=False, site=True),
    "followers": Topic(email=False, site=True),
    "listing": Topic(email=True, site=True),
    "offers": Topic(email=True, site=True, was="activity"),
    "teams": Topic(email=True, site=True, was="activity"),
    "badges": Topic(email=False, site=True),
    "minecraft": Topic(email=False, site=True),
    "hungerapi": Topic(email=True, site=True),
    "sign_in": Topic(email=True, site=None),
}
EMAIL_TOPICS = tuple(key for key, topic in TOPICS.items() if topic.email is not None)
SITE_TOPICS = tuple(key for key, topic in TOPICS.items() if topic.site is not None)
# Unsubscribe links in emails sent before some topics were told apart.
RETIRED = {
    old: tuple(key for key, topic in TOPICS.items() if topic.was == old)
    for old in {topic.was for topic in TOPICS.values() if topic.was}
}

# The notifications (``notifications.kind``) that belong to a topic; the others are always shown.
KIND_TOPICS = {
    "release": "releases",
    "project": "followed_projects",
    "follower": "followers",
    "listing": "listing",
    "transfer": "offers",
    "maintainer": "offers",
    "team": "teams",
    "badge": "badges",
    "minecraft": "minecraft",
    "hungerapi": "hungerapi",
}


def wants_email(user: User, topic: str) -> bool:
    if topic in RETIRED:
        return any(wants_email(user, key) for key in RETIRED[topic])
    known = TOPICS.get(topic)
    if known is None or known.email is None:
        return True
    chosen = user.email_preferences or {}
    if known.was and topic not in chosen:
        return bool(chosen.get(known.was, known.email))
    return bool(chosen.get(topic, known.email))


def set_email(user: User, changes: dict[str, bool]) -> None:
    preferences = dict(user.email_preferences or {})
    for topic, on in changes.items():
        for key in RETIRED.get(topic, (topic,)):
            preferences[key] = on
    user.email_preferences = preferences


def wants_site(user: User, topic: str) -> bool:
    known = TOPICS.get(topic)
    if known is None or known.site is None:
        return True
    return bool((user.notification_preferences or {}).get("site", {}).get(topic, known.site))


def set_site(user: User, changes: dict[str, bool]) -> None:
    preferences = dict(user.notification_preferences or {})
    preferences["site"] = {**preferences.get("site", {}), **changes}
    user.notification_preferences = preferences


# Releases -------------------------------------------------------------------------------------


def release_emails(user: User, watch: ProjectWatch | None = None) -> str:
    """How ``user`` gets emails about releases (of one project): ``instant``, ``daily``,
    ``weekly`` or ``off``. Turning release emails off, or unsubscribing, ends them for every
    project, whatever was chosen for it."""
    if not wants_email(user, "releases"):
        return "off"
    if watch is not None and watch.email:
        return watch.email
    return str((user.notification_preferences or {}).get("release_emails", "instant"))


def release_versions(user: User, watch: ProjectWatch | None = None) -> str:
    """``all``, or ``stable`` to hear nothing about betas and alphas."""
    if watch is not None and watch.versions:
        return watch.versions
    return str((user.notification_preferences or {}).get("release_versions", "all"))


def set_releases(user: User, *, emails: str | None = None, versions: str | None = None) -> None:
    preferences = dict(user.notification_preferences or {})
    if emails:
        preferences["release_emails"] = emails
    if versions:
        preferences["release_versions"] = versions
    user.notification_preferences = preferences
