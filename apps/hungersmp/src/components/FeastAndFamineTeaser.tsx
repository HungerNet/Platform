import { Button } from "@hungernet/ui";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { STATES } from "../feastAndFamine";
import { useFeastAndFamine } from "../stats";
import { stateName, WorldNow } from "./WorldNow";

/** Home's teaser: the world right now, if the server tells. */
export function FeastAndFamineTeaser() {
  const { data } = useFeastAndFamine();
  return (
    <div className="hn-container smp-compare-teaser">
      <div className="hn-band-head">
        <span className="smp-label">Our own mod</span>
        <h2>Feast &amp; Famine</h2>
        <p>One living world for the whole server: good harvests, famines, and Blights with champions worth hunting. No client mod needed.</p>
        <Button asChild variant="ghost" trailingIcon={<ArrowRight />} className="smp-compare-link">
          <Link to="/feast-and-famine">See timings and drops</Link>
        </Button>
      </div>
      <div className="smp-teaser-world">
        {data?.world && <WorldNow data={data} />}
        <ol className="smp-state-steps" aria-label="States of the world, from best to worst">
          {STATES.map((state) => (
            <li key={state.id} data-state={state.id} data-now={data?.world?.state === state.id || undefined}>
              {stateName(data, state.id)}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
