# GitHub Actions

- `ci.yml` — frontend lint/typecheck/test/build and backend ruff + pytest.
- `deploy-api.yml` — builds the API image and deploys it to the VPS ([docs/deployment/backend-vps.md](../../docs/deployment/backend-vps.md)).

Both trigger on pushes to `main`; the repository's default branch is `master`, so run them manually or align the branch filters.