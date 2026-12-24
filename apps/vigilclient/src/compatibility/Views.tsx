import { StatusTag } from "./Status";
import { formatDay, type Cell, type Compatibility } from "./model";

interface ViewProps {
  file: Compatibility;
  /** Everything the filters leave, also what is hidden because it isn't supported. */
  cells: Cell[];
  shown: ReadonlySet<Cell>;
  onOpen: (cell: Cell) => void;
}

function setupName(file: Compatibility, cell: Cell) {
  const { minecraft, client, loader, edition, system } = cell;
  return `Minecraft ${minecraft}, ${file.clients[client]?.name}, ${file.loaders[loader]?.name}, ${file.editions[edition]?.name}, ${file.systems[system]?.name}`;
}

/** One table for each edition and system: versions of Minecraft across, clients and loaders down. */
export function GridView({ file, cells, shown, onOpen }: ViewProps) {
  const versions = file.minecraft.map((entry) => entry.version).filter((version) => cells.some((cell) => shown.has(cell) && cell.minecraft === version));
  const byId = new Map(cells.map((cell) => [cell.id, cell]));
  const visible = [...shown];
  return (
    <div className="vg-grids">
      {Object.keys(file.editions).flatMap((edition) =>
        Object.keys(file.systems).map((system) => {
          const here = visible.filter((cell) => cell.edition === edition && cell.system === system);
          if (!here.length) return null;
          const setups = Object.keys(file.clients).flatMap((client) =>
            Object.keys(file.loaders).filter((loader) => here.some((cell) => cell.client === client && cell.loader === loader)).map((loader) => ({ client, loader })),
          );
          const title = `${file.editions[edition].name} on ${file.systems[system].name}`;
          return (
            <section key={`${edition}/${system}`}>
              <h2 className="vg-grid-title">{title}</h2>
              <div className="hn-table-wrap" tabIndex={0} role="region" aria-label={title}>
                <table className="vg-grid">
                  <thead>
                    <tr>
                      <th scope="col">Client and loader</th>
                      {versions.map((version) => (
                        <th key={version} scope="col">
                          {version}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {setups.map(({ client, loader }) => (
                      <tr key={`${client}/${loader}`}>
                        <th scope="row">
                          <span>{file.clients[client].name}</span>
                          <span>{file.loaders[loader].name}</span>
                        </th>
                        {versions.map((version) => {
                          const cell = byId.get([version, client, loader, edition, system].join("/"));
                          return (
                            <td key={version}>
                              {cell && (
                                <button
                                  type="button"
                                  className="vg-cell"
                                  data-dim={!shown.has(cell) || undefined}
                                  title={[cell.status.name, ...cell.notes].join(" · ")}
                                  aria-label={`${setupName(file, cell)}: ${cell.status.name}`}
                                  onClick={() => onOpen(cell)}
                                >
                                  <StatusTag status={cell.status} compact />
                                </button>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          );
        }),
      )}
    </div>
  );
}

/** Every combination as a row with its details, grouped by version of Minecraft. */
export function ListView({ file, shown, onOpen }: ViewProps) {
  const rows = [...shown];
  return (
    <div className="hn-table-wrap">
      <table className="hn-table vg-list">
        <thead>
          <tr>
            <th scope="col">Client</th>
            <th scope="col">Loader</th>
            <th scope="col">Vigil</th>
            <th scope="col">System</th>
            <th scope="col">Status</th>
            <th scope="col">Last tested</th>
            <th scope="col">Note</th>
          </tr>
        </thead>
        {file.minecraft.map(({ version }) => {
          const group = rows.filter((cell) => cell.minecraft === version);
          if (!group.length) return null;
          return (
            <tbody key={version}>
              <tr className="vg-list-group">
                <th scope="rowgroup" colSpan={7}>
                  Minecraft {version} <span>{group.length}</span>
                </th>
              </tr>
              {group.map((cell) => (
                <tr key={cell.id} data-interactive="true" onClick={() => onOpen(cell)}>
                  <td data-col="client">{file.clients[cell.client]?.name}</td>
                  <td data-col="loader">{file.loaders[cell.loader]?.name}</td>
                  <td data-col="edition">{file.editions[cell.edition]?.name}</td>
                  <td data-col="system">{file.systems[cell.system]?.name}</td>
                  <td data-col="status">
                    {/* The row takes clicks anywhere; this is the way in for keyboards and screen readers. */}
                    <button
                      type="button"
                      className="vg-list-open"
                      aria-label={`${setupName(file, cell)}: ${cell.status.name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpen(cell);
                      }}
                    >
                      <StatusTag status={cell.status} />
                    </button>
                  </td>
                  <td data-col="tested" className="hn-muted">
                    {cell.test?.date && formatDay(cell.test.date)}
                    {cell.test?.vigil && <span className="vg-list-version">{cell.test.vigil}</span>}
                  </td>
                  <td data-col="note" className="hn-muted">
                    {cell.notes.join(" · ")}
                  </td>
                </tr>
              ))}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}
