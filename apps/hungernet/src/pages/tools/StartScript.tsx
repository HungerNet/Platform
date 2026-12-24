import { Card, Field, Input, RadioCards, SegmentedControl, Select, ToggleRow } from "@hungernet/ui";
import { useEffect, useState } from "react";
import { startScript, validJar, type Flags, type System } from "./lib/startScript";
import { Output, ToolPage } from "./parts";

export function StartScript() {
  const [jar, setJar] = useState("server.jar");
  const [memory, setMemory] = useState("4");
  const [flags, setFlags] = useState<Flags>("aikar");
  const [java, setJava] = useState<"21" | "25">("25");
  const [system, setSystem] = useState<System>("linux");
  const [restart, setRestart] = useState(true);
  const [nogui, setNogui] = useState(true);
  // Not at first: the page's HTML is the same for everyone.
  useEffect(() => {
    if (/Win/i.test(navigator.userAgent)) setSystem("windows");
  }, []);

  const memoryGb = Number(memory);
  const jarError = validJar(jar) ? undefined : "The file's name, e.g. paper.jar, without spaces";
  const memoryError = memoryGb >= 0.5 && memoryGb <= 256 ? undefined : "Between 0.5 and 256 GB";
  const script = jarError || memoryError ? null : startScript({ jar, memoryGb, flags, java: java === "21" ? 21 : 25, system, restart, nogui });

  return (
    <ToolPage path="/tools/start-script" title="Start script" description="A script that starts your server with enough memory and garbage collection that doesn't stutter.">
      <Card>
        <div className="hn-stack" style={{ gap: "var(--space-5)" }}>
          <div className="hn-grid" style={{ ["--grid-min" as string]: "13rem" } as React.CSSProperties}>
            <Field label="Server file" error={jarError}>
              <Input mono value={jar} autoComplete="off" spellCheck={false} onChange={(event) => setJar(event.target.value.trim())} />
            </Field>
            <Field label="Memory" error={memoryError} hint="Leave at least 1 to 2 GB of the machine's memory for the system.">
              <Input value={memory} inputMode="decimal" suffix={<span className="hub-unit">GB</span>} onChange={(event) => setMemory(event.target.value.replace(",", ".").trim())} />
            </Field>
            <Field label="Minecraft version">
              <Select
                value={java}
                onValueChange={setJava}
                options={[
                  { value: "25", label: "26.1 and newer (Java 25)" },
                  { value: "21", label: "1.20.5 to 1.21.11 (Java 21)" },
                ]}
              />
            </Field>
          </div>
          <RadioCards<Flags>
            aria-label="Java flags"
            value={flags}
            onValueChange={setFlags}
            options={[
              { value: "aikar", label: "Aikar's flags", description: "The usual choice, tuned for Minecraft. Good for up to about 12 GB and most processors." },
              { value: "zgc", label: "ZGC", description: "Almost no pauses. For 12 GB or more and a processor with cores to spare." },
              { value: "none", label: "None", description: "Java's defaults. Fine for a small server with friends." },
            ]}
          />
          <div className="hn-stack" style={{ gap: "var(--space-2)" }}>
            <ToggleRow label="Start again when it stops" description="After a crash, and when /restart or /stop is used." checked={restart} onCheckedChange={setRestart} />
            <ToggleRow label="Without the server's window" description="Use the console instead. Needed on machines without a screen." checked={nogui} onCheckedChange={setNogui} />
          </div>
        </div>
      </Card>
      {script && (
        <Output
          lines
          title={script.name}
          description={
            system === "windows" ? (
              "Save it next to the server file, then double-click it."
            ) : (
              <>
                Save it next to the server file, then run <code>chmod +x start.sh</code> once and <code>./start.sh</code> to start.
              </>
            )
          }
          text={script.text}
          fileName={script.name}
          action={
            <SegmentedControl<System>
              aria-label="System"
              value={system}
              onValueChange={setSystem}
              options={[
                { value: "linux", label: "Linux, macOS" },
                { value: "windows", label: "Windows" },
              ]}
            />
          }
        />
      )}
    </ToolPage>
  );
}
