import { Button, useCopy } from "@hungernet/ui";
import { Check, Copy } from "lucide-react";
import { SERVER_ADDRESS } from "../server";

export function CopyIpButton({ size, variant = "primary" }: { size?: "sm" | "lg"; variant?: "primary" | "secondary" }) {
  const [copied, copy] = useCopy(1600);
  return (
    <Button
      variant={variant}
      size={size}
      leadingIcon={copied ? <Check /> : <Copy />}
      onClick={() => void copy(SERVER_ADDRESS)}
      aria-label={`Copy server address ${SERVER_ADDRESS}`}
    >
      <span aria-live="polite">{copied ? "Copied" : size === "sm" ? "Copy IP" : SERVER_ADDRESS}</span>
    </Button>
  );
}
