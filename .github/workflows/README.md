# GitHub Actions

- `ci.yml` — frontend lint/typecheck/test/build; backend ruff, format, mypy and pytest; migrations and tests on PostgreSQL; browser journeys ([docs/testing.md](../../docs/testing.md)). After all of it has passed on `master`, it moves the branch `production` there, which the API's server follows ([docs/deployment/README.md](../../docs/deployment/README.md#branches)).
- `deploy-frontends.yml` — deploys one site or all of them to Cloudflare. **Manual only** ([docs/deployment/README.md](../../docs/deployment/README.md)).
- `deploy-api.yml` — builds the API image and deploys it to the VPS ([docs/deployment/backend-vps.md](../../docs/deployment/backend-vps.md)). **Manual only**: production runs on Calagopus ([docs/deployment/calagopus.md](../../docs/deployment/calagopus.md)), which deploys itself on restart.

- `audit.yml` — known security problems in our libraries: every Monday, and when a lockfile changes.

Actions and Docker images are pinned to exact versions; Dependabot (`.github/dependabot.yml`) proposes newer ones.

CI runs on pushes to `master` (the default branch) and on pull requests. `deploy-api.yml` runs only when started by hand (Actions > Build and deploy API > Run workflow) and deploys only from `master`.
