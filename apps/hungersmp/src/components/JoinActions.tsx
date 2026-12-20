import { Button } from "@hungernet/ui";
import { Play } from "lucide-react";
import type { ReactNode } from "react";
import { LUNAR_URL } from "../server";
import { CopyIpButton } from "./CopyIp";

export function JoinActions({ extra }: { extra?: ReactNode }) {
  return (
    <>
      <CopyIpButton size="lg" />
      <Button asChild size="lg" leadingIcon={<Play />}>
        <a href={LUNAR_URL}>Play with Lunar Client</a>
      </Button>
      {extra}
    </>
  );
}
