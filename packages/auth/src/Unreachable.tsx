import { ErrorState } from "@hungernet/ui";
import { useAuth } from "./AuthProvider";

/** In place of a page that needs to know who is signed in, while the API doesn't answer. */
export function Unreachable({ page }: { page?: boolean }) {
  const { refresh } = useAuth();
  return (
    <ErrorState
      page={page}
      title="HungerNet can't be reached"
      description="Check your connection. We'll keep trying, and this page comes back by itself."
      onRetry={() => void refresh()}
    />
  );
}
