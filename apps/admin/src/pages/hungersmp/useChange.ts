import { useRefresh, useSudo } from "@hungernet/auth";
import { useState } from "react";
import { failure } from "../../lib";
import { HUNGERAPI, WHY } from "./types";

/**
 * Changes to HungerAPI: they need Sudo, and every tab shows something of the others. `error` is
 * what went wrong with the last one.
 */
export function useChange() {
  const { withSudo } = useSudo();
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run<T>(work: () => Promise<T>, onFail?: (cause: unknown) => boolean): Promise<T | undefined> {
    setBusy(true);
    setError("");
    try {
      const result = await withSudo(work, WHY);
      void refresh(HUNGERAPI);
      return result;
    } catch (cause) {
      if (!onFail?.(cause)) setError(failure(cause, "That didn't work. Try again.") ?? "");
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  return { run, busy, error };
}
