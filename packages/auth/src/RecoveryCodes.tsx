import { Button, Callout, useCopy } from "@hungernet/ui";
import { Check, Copy, Download } from "lucide-react";

/** Recovery codes, shown once: copy them or save a file. */
export function RecoveryCodes({ codes }: { codes: readonly string[] }) {
  const [copied, copy] = useCopy();
  const text = `HungerNet recovery codes\nSaved ${new Date().toLocaleDateString()}. Each code works once.\n\n${codes.join("\n")}\n`;

  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "hungernet-recovery-codes.txt";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="hn-stack" style={{ gap: "var(--space-3)" }}>
      <Callout tone="warning" title="Save these now">
        This is the only time they're shown. If you lose your phone, a recovery code is how you get back in.
      </Callout>
      <ul className="hn-recovery-codes" aria-label="Recovery codes">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="hn-cluster">
        <Button size="sm" leadingIcon={copied ? <Check /> : <Copy />} onClick={() => void copy(codes.join("\n"))}>
          {copied ? "Copied" : "Copy all"}
        </Button>
        <Button size="sm" leadingIcon={<Download />} onClick={download}>
          Save as a file
        </Button>
      </div>
    </div>
  );
}
