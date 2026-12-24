import { Card, CopyField, Field, Input, SegmentedControl } from "@hungernet/ui";
import { useState } from "react";
import { otherSide, SEARCH_RADIUS, type Dimension } from "./lib/portal";
import { Guide, ToolPage } from "./parts";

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
      <Guide
        title="How to link two Nether portals"
        questions={[
          {
            question: "Do I multiply or divide by 8?",
            answer: "Going from the Overworld to the Nether, divide X and Z by 8. Going from the Nether to the Overworld, multiply them by 8. Y, the height, stays as it is.",
          },
          {
            question: "Why does my portal lead to the wrong place?",
            answer: `The game found another portal closer than the one you meant. In the Nether it looks up to ${SEARCH_RADIUS.nether} blocks around the matching place, in the Overworld up to ${SEARCH_RADIUS.overworld}. Build the portal exactly at the calculated place, or break the one it goes to by mistake.`,
          },
          {
            question: "How far apart do two portals have to be?",
            answer: `Portals that are close together in the Overworld can end up at the same one in the Nether, because ${SEARCH_RADIUS.overworld} blocks there are only ${SEARCH_RADIUS.nether} in the Nether. If each has a portal of its own at its calculated place, the nearest one wins and they stay apart.`,
          },
          {
            question: "Does the height matter?",
            answer: "It isn't converted, but it counts when the game compares distances. With several portals above each other, build both ends at about the same height.",
          },
        ]}
      >
        <p>One block in the Nether is eight blocks in the Overworld, so a portal belongs at a matching place on the other side. If it is off, the game may make a new portal or send you to somebody else&apos;s.</p>
        <ol>
          <li>Stand in your first portal and note X and Z. On Java Edition they are on the F3 screen; on Bedrock Edition, turn on Show Coordinates.</li>
          <li>Enter them above and choose which dimension you are in.</li>
          <li>Go to the calculated place in the other dimension, build a portal there and light it.</li>
          <li>Walk through it in both directions to see that the two belong together.</li>
        </ol>
      </Guide>
    </ToolPage>
  );
}
