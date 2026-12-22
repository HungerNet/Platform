"""Outgoing email. See ``service`` (outbox and delivery), ``templates`` and ``transports``."""

from app.services.email.service import (
    EmailWorker,
    email_available,
    get_settings,
    mask_email,
    process_due,
    queue_email,
    read_unsubscribe_token,
    set_transport_override,
    unsubscribe_token,
    verified_address,
    wants,
)

__all__ = [
    "EmailWorker",
    "email_available",
    "get_settings",
    "mask_email",
    "process_due",
    "queue_email",
    "read_unsubscribe_token",
    "set_transport_override",
    "unsubscribe_token",
    "verified_address",
    "wants",
]
