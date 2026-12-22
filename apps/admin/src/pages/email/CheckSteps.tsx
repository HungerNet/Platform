import { CheckCircle2, XCircle } from "lucide-react";
import type { CheckStep } from "./types";

/** What a connection test tried, one line each. */
export function CheckSteps({ steps }: { steps: ReadonlyArray<CheckStep> }) {
  return (
    <ul className="admin-steps">
      {steps.map((step) => (
        <li key={step.name} data-ok={step.ok}>
          {step.ok ? <CheckCircle2 aria-hidden="true" /> : <XCircle aria-hidden="true" />}
          <div>
            <strong>
              {step.name}
              <span className="hn-visually-hidden">{step.ok ? " passed" : " failed"}</span>
            </strong>
            <span className="hn-muted">{step.detail}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
