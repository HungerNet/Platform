import { Button, Callout, DescriptionList, Dialog, useCopy } from "@hungernet/ui";
import { Check, Download as DownloadIcon, Link2 } from "lucide-react";
import { Link } from "react-router-dom";
import { EDITIONS, fileOf, useReleases, type Edition } from "../releases";
import { StatusTag } from "./Status";
import { affects, formatDay, issueState, type Cell, type Compatibility } from "./model";

interface DetailsProps {
  file: Compatibility;
  cells: Cell[];
  cell: Cell | undefined;
  /** The version of Vigil shown; `null` if the releases could not be loaded. */
  vigil: string | null;
  onOpen: (cell: Cell) => void;
  onClose: () => void;
}

/** Everything the file says about one combination, and the same setup with the other edition or system. */
export function Details({ file, cells, cell, vigil, onOpen, onClose }: DetailsProps) {
  const [copied, copy] = useCopy();
  if (!cell) return null;
  const { minecraft, client, loader, edition, system, status, test } = cell;
  const version = file.minecraft.find((entry) => entry.version === minecraft);
  const issues = status.works ? file.issues.filter((issue) => affects(issue, cell) && issueState(issue, vigil) === "open") : [];
  const siblings = cells.filter(
    (other) => other !== cell && other.minecraft === minecraft && other.client === client && other.loader === loader && other.status.id !== "nonexistent",
  );
  const facts = [
    test?.date && { term: "Last tested", detail: `${formatDay(test.date)}${test.vigil ? ` with Vigil ${test.vigil}` : ""}` },
    cell.notes.length > 0 && { term: "Note", detail: cell.notes.join(" · ") },
    { term: "Client", detail: [file.clients[client]?.name, file.clients[client]?.note].filter(Boolean).join(" · ") },
    { term: "Loader", detail: file.loaders[loader]?.name },
    status.works && version?.checks && { term: "Checks", detail: file.checks[version.checks] ?? version.checks },
    status.works && cell.since && { term: "Supported since", detail: `Vigil ${cell.since}` },
    status.works && cell.until && { term: "Supported until", detail: `Before Vigil ${cell.until}` },
    file.editions[edition]?.file && { term: "File", detail: <code>{file.editions[edition].file}</code> },
  ].filter((fact) => fact !== false && fact !== undefined && fact !== "");

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      size="lg"
      title={`Minecraft ${minecraft} · ${file.clients[client]?.name} · ${file.loaders[loader]?.name}`}
      description={`${file.editions[edition]?.name} on ${file.systems[system]?.name}`}
      footer={
        <>
          <Button variant="ghost" leadingIcon={copied ? <Check /> : <Link2 />} onClick={() => void copy(window.location.href)}>
            {copied ? "Copied" : "Copy link"}
          </Button>
          {status.works && edition in EDITIONS && <DownloadButton edition={edition as Edition} vigil={vigil} />}
        </>
      }
    >
      <div className="vg-details">
        <div className="vg-details-status">
          <StatusTag status={status} />
          <p>{status.text}</p>
        </div>
        <DescriptionList items={facts} />
        {issues.map((issue) => (
          <Callout key={issue.text} tone="warning" title="Known issue">
            {issue.text}
          </Callout>
        ))}
        {siblings.length > 0 && (
          <div>
            <h3>The same setup with</h3>
            <ul className="vg-siblings">
              {siblings.map((other) => (
                <li key={other.id}>
                  <button type="button" onClick={() => onOpen(other)}>
                    <span>
                      {file.editions[other.edition]?.name} on {file.systems[other.system]?.name}
                    </span>
                    <StatusTag status={other.status} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Dialog>
  );
}

function DownloadButton({ edition, vigil }: { edition: Edition; vigil: string | null }) {
  const releases = useReleases().data;
  const release = vigil ? releases?.find((entry) => entry.tag_name === vigil) : releases?.[0];
  const file = release && fileOf(release, edition);
  const label = `Download ${EDITIONS[edition].name}`;
  return (
    <Button asChild variant="primary" leadingIcon={<DownloadIcon />}>
      {file ? <a href={file.browser_download_url}>{label}</a> : <Link to="/download">{label}</Link>}
    </Button>
  );
}
