import { dayName, uptime, type ComponentView } from "../view";

/** The bars as numbers. */
export function DayTable({ views }: { views: readonly ComponentView[] }) {
  const measured = views[0].days.map(({ day }, index) => ({ day, index })).filter(({ index }) => views.some(({ days }) => days[index].checks > 0));
  if (measured.length === 0) return null;
  return (
    <details className="st-table">
      <summary>Show the days as a table</summary>
      <div className="hn-table-wrap" tabIndex={0} role="region" aria-label="Uptime by day">
        <table className="hn-table">
          <thead>
            <tr>
              <th scope="col">Day</th>
              {views.map(({ component }) => (
                <th key={component.id} scope="col" className="hn-cell-numeric">
                  {component.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {measured.reverse().map(({ day, index }) => (
              <tr key={day}>
                <th scope="row">{dayName(day)}</th>
                {views.map(({ component, days }) => (
                  <td key={component.id} className="hn-cell-numeric">
                    {uptime(days[index].checks, days[index].failures) ?? "Not checked"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
