# GitHub Actions

- `ci.yml` — frontend lint/typecheck/test/build and backend ruff + pytest.
- `deploy-api.yml` — builds the API image and deploys it to the VPS ([docs/deployment/backend-vps.md](../../docs/deployment/backend-vps.md)).

Both trigger on pushes to `master` (the default branch). CI also runs on pull requests; `deploy-api.yml` can be run manually (workflow_dispatch) and deploys only from `master`.