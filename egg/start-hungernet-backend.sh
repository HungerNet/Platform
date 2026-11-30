#!/bin/bash
set -euo pipefail

cd /home/container
git config --global --add safe.directory /home/container 2>/dev/null || true
export PATH="/home/container/.local/bin:${PATH}"
export UV_CACHE_DIR=/home/container/.cache/uv
export UV_PYTHON_DOWNLOADS=never
export UV_PROJECT_ENVIRONMENT=/home/container/.venv

if [[ "${AUTO_UPDATE:-0}" == "1" ]] && [[ -d .git ]]; then
  echo "[start] Auto-update: pulling ${GIT_BRANCH:-master}"
  if ! git pull --ff-only origin "${GIT_BRANCH:-master}"; then
    echo "[start] git pull failed - starting the current checkout" >&2
  fi
fi

cd /home/container/backend
echo "[start] Syncing Python dependencies with uv"
uv sync --frozen --no-dev --python "$(command -v python3)"

echo "[start] Applying database migrations"
uv run --no-sync alembic upgrade head

if [[ "${SUPERUSER_ROTATE_ON_START:-0}" == "1" ]]; then
  echo "[start] Rotating superuser password and authenticator seed (set 'Rotate superuser on start' back to 0 afterwards)"
  uv run --no-sync python -m app.cli setup-superuser
fi

echo "[start] Starting API on port ${SERVER_PORT}"
exec uv run --no-sync uvicorn app.main:app --host 0.0.0.0 --port "${SERVER_PORT}" --proxy-headers --forwarded-allow-ips "${FORWARDED_ALLOW_IPS:-*}"