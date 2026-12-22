import { SegmentedControl } from "@hungernet/ui";
import { useState } from "react";
import type { EmailPreview } from "./types";

/** An email as it will look. The frame is sandboxed: no scripts, and links don't open. */
export function PreviewFrame({ preview }: { preview: EmailPreview }) {
  const [view, setView] = useState<"html" | "text">("html");
  return (
    <div className="admin-preview">
      <div className="admin-preview-head">
        <div className="admin-cell-main">
          <span>Subject</span>
          <strong>{preview.subject}</strong>
        </div>
        <SegmentedControl
          aria-label="Version"
          value={view}
          onValueChange={setView}
          options={[
            { value: "html", label: "Styled" },
            { value: "text", label: "Plain text" },
          ]}
        />
      </div>
      {view === "html" ? <iframe title="Email preview" sandbox="" srcDoc={preview.html} /> : <pre>{preview.text}</pre>}
    </div>
  );
}
