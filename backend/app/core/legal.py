"""The current terms of service and privacy policy, as recorded on each account.

Each version is the document's effective date. Keep them equal to ``TERMS_EFFECTIVE`` and
``PRIVACY_EFFECTIVE`` in ``apps/hungernet/src/pages/Legal.tsx``. Bumping one is what asks
people again: everyone signed in sees a banner until they accept the new terms (or, for the
privacy policy, which needs notice rather than consent, until they've seen the update).
"""

TERMS_VERSION = "2026-12-20"
PRIVACY_VERSION = "2026-12-23"
