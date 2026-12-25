FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76 AS build

COPY --from=ghcr.io/astral-sh/uv:0.11.32@sha256:df4cae8f3a96d175e2e5f992e597550000edbe78fdc2594d5cd8de1a217f504c /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_NO_CACHE=1 \
    UV_PROJECT_ENVIRONMENT=/opt/venv \
    UV_PYTHON_DOWNLOADS=never
WORKDIR /build

# The versions in uv.lock, which are the ones the tests ran with.
COPY pyproject.toml uv.lock README.md ./
COPY app ./app
RUN uv sync --locked --no-dev --no-editable

FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76 AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH"
WORKDIR /srv/app

RUN groupadd --system app && useradd --system --gid app --create-home app \
    && install -d -o app -g app /srv/app/media /srv/app/backups
COPY --from=build /opt/venv /opt/venv
COPY --chown=app:app alembic.ini ./alembic.ini
COPY --chown=app:app alembic ./alembic

USER app
EXPOSE 8000
# The API works out the visitor's address itself, from TRUSTED_PROXIES (docs/security.md).
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-proxy-headers"]
