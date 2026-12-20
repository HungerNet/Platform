# GitHub Actions

- `ci.yml` — frontend lint/typecheck/test/build and backend ruff + pytest.
- `deploy-api.yml` — builds the API image and deploys it to the VPS ([docs/deployment/backend-vps.md](../../docs/deployment/backend-vps.md)). **Manual only**: production runs on Calagopus ([docs/deployment/calagopus.md](../../docs/deployment/calagopus.md)), which deploys itself on restart.

CI runs on pushes to `master` (the default branch) and on pull requests. `deploy-api.yml` runs only when started by hand (Actions > Build and deploy API > Run workflow) and deploys only from `master`.