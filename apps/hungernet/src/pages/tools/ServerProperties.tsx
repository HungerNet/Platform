import { Button, Callout, Card, Dialog, Field, Input, Select, Switch, Textarea, ToggleRow, useToast } from "@hungernet/ui";
import { RotateCcw, Upload } from "lucide-react";
import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { GROUPS, parseProperties, problem, PROPERTIES, valueOf, warnings, writeProperties, type Property, type Values } from "./lib/properties";
import { Output, ToolPage } from "./parts";

export function ServerProperties() {
  const toast = useToast();
  const [values, setValues] = useState<Values>({});
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [importing, setImporting] = useState(false);
  const [pasted, setPasted] = useState("");

  const set = (key: string, value: string) => setValues((current) => ({ ...current, [key]: value }));
  const wrong = PROPERTIES.filter((property) => problem(property, valueOf(property, values)));
  const text = writeProperties(values, onlyChanged);

  const read = (file: string) => {
    const next = parseProperties(file);
    const count = Object.keys(next).length;
    if (count === 0) return toast.error("Nothing to read", "That doesn't look like a server.properties file.");
    // § is awkward to edit, so show & instead.
    if (next.motd) next.motd = next.motd.replace(/§/g, "&");
    setValues(next);
    setImporting(false);
    setPasted("");
    toast.success(`Read ${count} settings`);
  };

  return (
    <ToolPage
      path="/tools/server-properties"
      wide
      title="server.properties generator"
      crumb="server.properties"
      description="Every setting explained, with the file ready to download. Nothing you enter leaves your browser."
    >
      <div className="hn-cluster">
        <Button leadingIcon={<Upload />} onClick={() => setImporting(true)}>
          Start from your file
        </Button>
        {Object.keys(values).length > 0 && (
          <Button variant="ghost" leadingIcon={<RotateCcw />} onClick={() => setValues({})}>
            Back to the defaults
          </Button>
        )}
      </div>
      <div className="hub-properties">
        <div className="hn-stack" style={{ gap: "var(--space-5)" }}>
          {GROUPS.map((group) => (
            <Card key={group.title} title={group.title} description={group.description}>
              <div className="hub-property-list">
                {group.properties.map((property) => (
                  <PropertyField key={property.key} property={property} value={valueOf(property, values)} onChange={(value) => set(property.key, value)} />
                ))}
              </div>
            </Card>
          ))}
        </div>
        <div className="hub-properties-result">
          {warnings(values).map((warning) => (
            <Callout key={warning} tone="warning">
              {warning}
            </Callout>
          ))}
          {wrong.length > 0 && <Callout tone="danger">Fix {wrong.map((property) => property.label.toLowerCase()).join(", ")} first.</Callout>}
          <Output
            title="server.properties"
            description="Stop the server, replace its file, and start it again."
            text={text || "# Everything is at its default."}
            fileName="server.properties"
          />
          <ToggleRow label="Only what differs from the defaults" description="The server fills in the rest." checked={onlyChanged} onCheckedChange={setOnlyChanged} />
        </div>
      </div>
      <Dialog
        open={importing}
        onOpenChange={setImporting}
        title="Start from your file"
        description="Settings this page doesn't know are kept as they are."
        onSubmit={() => read(pasted)}
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setImporting(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={!pasted.trim()}>
              Read it
            </Button>
          </>
        }
      >
        <div className="hn-stack">
          <input
            type="file"
            accept=".properties,.txt,text/plain"
            aria-label="Choose server.properties"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              if (file.size > 256 * 1024) return toast.error("That file is too large", "A server.properties file is a few kilobytes.");
              void file.text().then(read, () => toast.error("Couldn't read the file"));
            }}
          />
          <Field label="Or paste it">
            <Textarea value={pasted} rows={10} spellCheck={false} onChange={(event) => setPasted(event.target.value)} />
          </Field>
        </div>
      </Dialog>
    </ToolPage>
  );
}

function PropertyField({ property, value, onChange }: { property: Property; value: string; onChange: (value: string) => void }) {
  const id = useId();
  const hint = (
    <>
      {property.hint}
      {property.key === "motd" && (
        <>
          {" "}
          <Link to="/tools/motd">Open the editor</Link>
        </>
      )}
    </>
  );
  const name = (
    <>
      {property.label} <code className="hub-property-key">{property.key}</code>
    </>
  );
  if (property.type === "switch") {
    return (
      <div className="hub-property-switch">
        <label htmlFor={id}>
          <span>{name}</span>
          {property.hint && <span className="hn-hint">{property.hint}</span>}
        </label>
        <Switch id={id} checked={value === "true"} onCheckedChange={(checked) => onChange(String(checked))} />
      </div>
    );
  }
  return (
    <Field label={name} hint={property.hint ? hint : undefined} error={problem(property, value)}>
      {property.type === "choice" ? (
        <Select
          value={value}
          onValueChange={onChange}
          options={property.options.some((option) => option.value === value) ? property.options : [...property.options, { value, label: value }]}
        />
      ) : property.type === "number" ? (
        <Input value={value} inputMode="numeric" suffix={property.unit ? <span className="hub-unit">{property.unit}</span> : undefined} onChange={(event) => onChange(event.target.value.trim())} />
      ) : (
        <Input value={value} mono={property.mono} placeholder={property.placeholder} autoComplete="off" spellCheck={false} onChange={(event) => onChange(event.target.value)} />
      )}
    </Field>
  );
}
