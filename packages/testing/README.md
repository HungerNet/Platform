# @hungernet/testing

What the component tests of the apps and packages share.

- `@hungernet/testing/setup` is the `setupFiles` entry of every `vitest.config.ts`: the
  jest-dom matchers, clean-up between tests, and the browser features jsdom lacks.
- `fakeApi({ "GET /users/me": {...} })` answers `fetch` calls to `/api/v1`. Requests nobody
  planned for get a 404, and `api.calls` lists everything that was asked.

```tsx
const api = fakeApi({
  "GET /teams/mine": [],
  "POST /teams": ({ body }) => ({ id: "t1", ...body }),
  "DELETE /teams/t1": refuse(403, "forbidden", "Not yours"),
});
```

See [docs/testing.md](../../docs/testing.md).
