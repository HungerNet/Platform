import { Button, Callout, Card, Field, Input, SegmentedControl, Tooltip } from "@hungernet/ui";
import { AlignCenter, Blend, Minus, Plus } from "lucide-react";
import { useRef, useState, type CSSProperties } from "react";
import { useSearchParams } from "react-router-dom";
import {
  center,
  COLORS,
  FORMATS,
  gradient,
  joinLines,
  MOTD_WIDTH,
  paint,
  splitLines,
  textWidth,
  toggleFormat,
  toMiniMessage,
  toMotdProperty,
  usesCustomColors,
  writeText,
  type Edited,
} from "./lib/text";
import { Output, ServerListEntry, ToolPage } from "./parts";

const EXAMPLE = ["&l&#ff5f6dM&#ff755ay&#ff8c48 &#ffa235S&#ffb922e&#ffc371r&#ffd18cver", "&7Survival &8· &fNew season out now"];

type Format = "properties" | "minimessage" | "ampersand";
const FORMATTED: Record<Format, { label: string; hint: string; write: (text: string) => string }> = {
  properties: { label: "server.properties", hint: "Replace the motd line in the file, then restart the server.", write: toMotdProperty },
  minimessage: { label: "MiniMessage", hint: "For motd in Velocity's velocity.toml, and plugins that use MiniMessage.", write: toMiniMessage },
  ampersand: { label: "& codes", hint: "For plugins that use the classic codes.", write: (text) => writeText(text, "&") },
};

export function MotdEditor() {
  const [params] = useSearchParams();
  const [lines, setLines] = useState<[string, string]>(() => {
    const given = params.get("text")?.slice(0, 2000).replace(/\r/g, "");
    const [first = "", second = ""] = given ? splitLines(given) : EXAMPLE;
    return [first, second];
  });
  const [format, setFormat] = useState<Format>("properties");
  const [stops, setStops] = useState(["#ff5f6d", "#ffc371"]);
  const [custom, setCustom] = useState("#1fbf8f");
  const fields = [useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null)];
  const active = useRef<0 | 1>(0);

  const update = (index: 0 | 1, text: string) => setLines((current) => (index === 0 ? [text, current[1]] : [current[0], text]));

  /** Restyles what's selected in the line last used. With nothing selected: puts `code` at the
   * cursor for what's typed next, or restyles the whole line when there's no code. */
  const change = (edit: (line: string, from: number, to: number) => Edited, code?: string) => {
    const index = active.current;
    const field = fields[index].current;
    const line = lines[index];
    const from = field?.selectionStart ?? line.length;
    const to = field?.selectionEnd ?? line.length;
    let edited: Edited;
    if (from !== to) edited = edit(line, from, to);
    else if (code) edited = { text: line.slice(0, from) + code + line.slice(from), from: from + code.length, to: from + code.length };
    else edited = edit(line, 0, line.length);
    update(index, edited.text);
    window.requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(edited.from, edited.to);
    });
  };
  const setColor = (value: string | null, code: string) => change((line, from, to) => paint(line, from, to, value), code);

  const source = joinLines(lines);
  const tooWide = lines.map((line) => textWidth(line) > MOTD_WIDTH);

  return (
    <ToolPage path="/tools/motd" title="MOTD editor" description="Write the two lines players see in the server list, with colours, gradients and formatting.">
      <Card title="Preview">
        <ServerListEntry name="Minecraft Server" lines={lines} players={{ online: 12, max: 100 }} />
      </Card>
      <Card title="Text" description="Select some of a line and press a button to change it, or type the codes yourself. Without a selection, a gradient colours the whole line.">
        <div className="hn-stack">
          <div className="hub-motd-tools" role="toolbar" aria-label="Formatting">
            {COLORS.map((item) => (
              <Tooltip key={item.code} content={`${item.label} (&${item.code})`}>
                <button type="button" className="hub-swatch" style={{ "--swatch": item.hex } as CSSProperties} aria-label={item.label} onClick={() => setColor(item.code, `&${item.code}`)} />
              </Tooltip>
            ))}
            <span className="hub-motd-custom">
              <input type="color" aria-label="Custom colour" value={custom} onChange={(event) => setCustom(event.target.value)} />
              <Button size="sm" onClick={() => setColor(custom, `&${custom}`)}>
                Use
              </Button>
            </span>
          </div>
          <div className="hub-motd-tools">
            {FORMATS.map((item) => (
              <Button key={item.code} size="sm" title={`&${item.code}`} onClick={() => change((line, from, to) => toggleFormat(line, from, to, item.key), `&${item.code}`)}>
                {item.label}
              </Button>
            ))}
            <Button size="sm" title="&r" onClick={() => setColor(null, "&r")}>
              No colour
            </Button>
            <Button size="sm" leadingIcon={<AlignCenter />} onClick={() => update(active.current, center(lines[active.current]))}>
              Center the line
            </Button>
          </div>
          {([0, 1] as const).map((index) => (
            <Field
              key={index}
              label={index === 0 ? "First line" : "Second line"}
              error={tooWide[index] ? "Too long: the end is cut off or wraps in the server list" : undefined}
            >
              <Input
                ref={fields[index]}
                mono
                value={lines[index]}
                autoComplete="off"
                spellCheck={false}
                onFocus={() => {
                  active.current = index;
                }}
                onChange={(event) => update(index, event.target.value)}
              />
            </Field>
          ))}
          <div className="hub-motd-gradient" role="group" aria-label="Gradient">
            <span className="hn-label">Gradient</span>
            {stops.map((stop, index) => (
              <input
                key={index}
                type="color"
                aria-label={`Colour ${index + 1}`}
                value={stop}
                onChange={(event) => setStops((current) => current.map((value, at) => (at === index ? event.target.value : value)))}
              />
            ))}
            {stops.length < 5 && (
              <Button size="sm" variant="ghost" leadingIcon={<Plus />} onClick={() => setStops((current) => [...current, "#ffffff"])}>
                Colour
              </Button>
            )}
            {stops.length > 2 && (
              <Button size="sm" variant="ghost" leadingIcon={<Minus />} onClick={() => setStops((current) => current.slice(0, -1))}>
                Colour
              </Button>
            )}
            <span className="hub-gradient-bar" style={{ backgroundImage: `linear-gradient(90deg, ${stops.join(", ")})` }} aria-hidden="true" />
            <Button size="sm" variant="primary" leadingIcon={<Blend />} onClick={() => change((line, from, to) => gradient(line, from, to, stops))}>
              Apply
            </Button>
          </div>
        </div>
      </Card>
      {format === "properties" && usesCustomColors(source) && (
        <Callout tone="info" title="Custom colours need the right server">
          Gradients and custom colours work in server.properties on Paper, Purpur, Folia and Spigot. Vanilla and Fabric servers only know the 16 colours there.
        </Callout>
      )}
      <Output
        title="Result"
        description={FORMATTED[format].hint}
        text={FORMATTED[format].write(source)}
        action={
          <SegmentedControl<Format>
            aria-label="Format"
            value={format}
            onValueChange={setFormat}
            options={(Object.keys(FORMATTED) as Format[]).map((value) => ({ value, label: FORMATTED[value].label }))}
          />
        }
      />
    </ToolPage>
  );
}
