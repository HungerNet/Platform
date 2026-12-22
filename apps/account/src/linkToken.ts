import { useEffect, useState } from "react";

/**
 * The token of an emailed link (`#token=...`). It's in the fragment so it never reaches a
 * server's logs, and it's taken out of the address bar at once so it isn't left in the
 * browser's history either.
 */
export function useLinkToken(): string {
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "");
  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
  }, []);
  return token;
}
