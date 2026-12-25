import { Button, ErrorState, LoadingState, PageHeader, Tabs, usePageTitle } from "@hungernet/ui";
import { Link, useSearchParams } from "react-router-dom";
import { formatDay } from "../compatibility/model";
import { Freshness } from "../components";
import { sourcePage, useLive } from "../live";
import { PAGES } from "../sitePages";
import { parseTriedAgainst, type TriedAgainst as TriedAgainstFile } from "../tried/model";
import { ResultTag, VersionResults } from "../tried/Results";
import { TRIED_AGAINST } from "../vigil";

export function TriedAgainst() {
  usePageTitle(PAGES["/tried-against"].title);
  const { data, error, loading, reload } = useLive(TRIED_AGAINST, parseTriedAgainst, true);
  const measured = data && [data.file.measured && `measured ${formatDay(data.file.measured)}`, data.file.vigil && `with the checks of ${data.file.vigil}`].filter(Boolean).join(" ");
  return (
    <div className="hn-container hn-container--wide vg-page">
      <PageHeader
        title="Tried against"
        description="Kinds of cheat module that were switched on in a world of our own, what each of Vigil's checks made of them, and honest play beside them. No cheat client is named: many have the same modules, and Vigil only sees how somebody moves and hits."
      />
      {data ? (
        <>
          <Freshness source={TRIED_AGAINST} data={data} detail={measured} failed={Boolean(error) || data.behind} loading={loading} onReload={() => void reload()} />
          <Results file={data.file} />
        </>
      ) : error ? (
        <ErrorState
          bordered
          title="Couldn't load the results"
          error={error}
          onRetry={() => void reload()}
          actions={
            <Button asChild>
              <a href={sourcePage(TRIED_AGAINST, null)}>Open them on GitHub</a>
            </Button>
          }
        />
      ) : (
        // The Worker puts the results here for readers without JavaScript (worker.ts).
        <div data-slot="tried-against">
          <LoadingState label="Loading what Vigil was tried against…" />
        </div>
      )}
    </div>
  );
}

function Results({ file }: { file: TriedAgainstFile }) {
  const [params, setParams] = useSearchParams();
  const asked = params.get("minecraft");
  const [first] = file.versions;
  const shown = file.versions.find((version) => version.minecraft === asked) ?? first;
  return (
    <>
      {file.results.length > 0 && (
        <section className="vg-tried-legend" aria-labelledby="results-title">
          <h2 id="results-title">What the results mean</h2>
          <dl className="vg-legend">
            {file.results.map((result) => (
              <div key={result.name}>
                <dt>
                  <ResultTag result={result.name} />
                </dt>
                <dd>{result.text}</dd>
              </div>
            ))}
            <div>
              <dt>
                <ResultTag result="Silent" />
              </dt>
              <dd>Honest play brought nothing up, as it should.</dd>
            </div>
            <div>
              <dt>
                <ResultTag result="Wrong" />
              </dt>
              <dd>Honest play brought something up, which it should not.</dd>
            </div>
          </dl>
        </section>
      )}
      <Tabs
        aria-label="Version of Minecraft"
        value={shown.minecraft}
        onValueChange={(next) => setParams(next === first.minecraft ? {} : { minecraft: next }, { replace: true, preventScrollReset: true })}
        items={file.versions.map((version) => ({
          value: version.minecraft,
          label: `Minecraft ${version.minecraft}`,
          content: <VersionResults version={version} results={file.results} />,
        }))}
      />
      <div className="vg-reference">
        {file.modules.length > 0 && (
          <section>
            <h2>What the modules do</h2>
            <dl className="vg-legend">
              {file.modules.map((module) => (
                <div key={module.name}>
                  <dt>{module.name}</dt>
                  <dd>{module.text}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        <section>
          <h2>How to read this</h2>
          <ul className="vg-issues">
            <li>Everything was measured with the settings that Vigil comes with. A result belongs to the checks it was measured with.</li>
            <li>The mildest settings of a cheat look like honest play. They stay unnoticed on purpose.</li>
            <li>
              <span>
                Did Vigil suspect an honest player? <Link to="/help#wrong">What to do then</Link>
              </span>
            </li>
          </ul>
        </section>
      </div>
    </>
  );
}
