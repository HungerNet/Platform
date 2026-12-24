import { Card, CopyField, Field, Input, SegmentedControl } from "@hungernet/ui";
import { useState } from "react";
import { otherSide, SEARCH_RADIUS, type Dimension } from "./lib/portal";
import { ToolPage } from "./parts";

const NAMES: Record<Dimension, string> = { overworld: "Overworld", nether: "Nether" };
const NUMBER = /^-?\d{1,8}(\.\d+)?$/;

export function NetherPortal() {
  const [from, setFrom] = useState<Dimension>("overworld");
  const [x, setX] = useState("");
  const [z, setZ] = useState("");
  const to: Dimension = from === "overworld" ? "nether" : "overworld";
  const valid = NUMBER.test(x) && NUMBER.test(z);
  const target = valid ? otherSide({ x: Number(x), z: Number(z) }, from) : null;
  const field = (label: string, value: string, set: (value: string) => void) => (
    <Field label={label} error={value && !NUMBER.test(value) && value !== "-" ? "Enter a number" : undefined}>
      <Input value={value} mono placeholder="0" inputMode="text" autoComplete="off" onChange={(event) => set(event.target.value.trim())} />
    </Field>
  );

  return (
    <ToolPage path="/tools/nether-portal" title="Nether portal calculator" crumb="Nether portals" description="Where to build the portal on the other side so the two link up.">
      <Card>
        <div className="hn-stack">
          <SegmentedControl<Dimension>
            aria-label="Where your portal is"
            value={from}
            onValueChange={setFrom}
            options={[
              { value: "overworld", label: "In the Overworld" },
              { value: "nether", label: "In the Nether" },
            ]}
          />
          <div className="hn-grid" style={{ ["--grid-min" as string]: "9rem" } as React.CSSProperties}>
            {field("X", x, setX)}
            {field("Z", z, setZ)}
          </div>
          <p className="hn-hint" style={{ margin: 0 }}>
            Press F3 (or turn on coordinates) and stand in the portal to see where it is.
          </p>
        </div>
      </Card>
      {target && (
        <Card title={`Build it in the ${NAMES[to]} at`}>
          <div className="hn-stack">
            <CopyField label="coordinates" value={`${target.x} ~ ${target.z}`} displayValue={`X ${target.x}, Z ${target.z}`} />
            <p className="hn-muted" style={{ margin: 0 }}>
              Any height works, though the same height as your first portal is safest. The game links to the nearest portal within {SEARCH_RADIUS[to]} blocks of this
              place and builds a new one when there is none, so light yours as close to it as you can.
            </p>
          </div>
        </Card>
      )}
    </ToolPage>
  );
}
