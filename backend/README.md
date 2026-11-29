# HungerNet API (backend)

FastAPI + async SQLAlchemy + Alembic. Layout: `app/api/v1/endpoints` (HTTP) → `app/services` (logic) → `app/db/models`; shared guards in `app/core/deps.py`.

```bash
uv sync
uv run alembic upgrade head          # squashed baseline + seeded project catalog
uv run uvicorn app.main:app --reload --port 8000
uv run pytest                        # needs JWT_SECRET (32+ chars) in the environment or ../.env
uv run ruff check . && uv run ruff format --check .
uv run python -m app.cli setup-superuser   # rotate superuser password + TOTP seed
```

On startup the API seeds system roles/permissions and creates the configured superuser if missing.

Docs: [environment](../docs/environment.md) · [authentication](../docs/authentication.md) · [admin & permissions](../docs/admin.md) · [deployment](../docs/deployment/README.md).
