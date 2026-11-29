// "See an example dashboard" (QA1-P1-11): what a guardian sees once a laptop is linked, without signing in.
// Invented data only, clearly labelled as an example, read-only (no Firestore reads or writes).
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/Button";
import { BackIcon } from "../../components/Icons";
import { EXAMPLE_CODE, EXAMPLE_FAMILY, exampleAlerts } from "./exampleData";
import { FamilyHeader, GuardianView } from "./FamilyViews";

export function FamilyExample({ onBack }: { onBack: () => void }) {
  const [now] = useState(() => Date.now());
  const bannerRef = useRef<HTMLDivElement>(null);
  useEffect(() => bannerRef.current?.focus(), []);
  return (
    <div className="page fam">
      <FamilyHeader />
      <div className="fam-example-banner" role="note" tabIndex={-1} ref={bannerRef} aria-label="Example dashboard">
        <div>
          <b>Example — not real alerts.</b> This is what your dashboard looks like once a parent’s laptop is linked. The
          family, laptops and messages are made up.
        </div>
        <Button variant="ghost" size="sm" icon={<BackIcon />} onClick={onBack}>
          Back to family circle
        </Button>
      </div>
      <GuardianView
        family={EXAMPLE_FAMILY}
        alerts={exampleAlerts(now)}
        alertsLoaded
        freshIds={new Set()}
        offline={false}
        now={now}
        code={EXAMPLE_CODE}
        codeExpiresAt={now + 23 * 3_600_000}
        codeBusy={false}
        onNewCode={() => {}}
        onRemove={() => {}}
        example
      />
    </div>
  );
}
