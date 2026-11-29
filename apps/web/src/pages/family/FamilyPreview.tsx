// DEV ONLY (FamilyPage renders this only when import.meta.env.DEV and ?preview=… is set): every /family state with
// invented sample data, for screenshots and QA while Google sign-in can't be completed unattended. No Firestore.
// ?preview=signed-out | signin-failed | create | code | dashboard | empty | offline | join | consent | bad-code | joined | paused | error | remove
import { useState } from "react";
import { Button } from "../../components/Button";
import { EXAMPLE_CODE_INFO, EXAMPLE_FAMILY, EXAMPLE_OWNER, exampleAlerts } from "./exampleData";
import {
  ConfirmDialog,
  CreateView,
  DeviceView,
  FamilyError,
  FamilyHeader,
  GuardianView,
  JoinFlow,
  SignedOutView,
  type JoinApi,
} from "./FamilyViews";

const OWNER = EXAMPLE_OWNER;
const FAMILY = EXAMPLE_FAMILY;
const sampleAlerts = exampleAlerts;
const CODE_INFO = EXAMPLE_CODE_INFO;

const fakeApi = (fail?: boolean): JoinApi => ({
  lookup: async (c) => (fail ? { ok: false, error: "bad_code" } : { ok: true, code: c.replace(/[\s-]/g, "").toUpperCase(), info: CODE_INFO }),
  join: async () => ({ ok: true }),
});

export function FamilyPreview({ kind }: { kind: string }) {
  const [now] = useState(() => Date.now());
  const [on, setOn] = useState(kind !== "paused");
  const [removeOpen, setRemoveOpen] = useState(kind === "remove");
  const noop = () => {};
  const code = { code: "K7Q4MP", expiresAtMs: now + 23 * 3_600_000 };
  const who = (
    <p className="fam-who">
      Signed in as sara.khan@example.com.{" "}
      <Button variant="text" size="sm" onClick={noop}>
        Sign out
      </Button>
    </p>
  );

  let header = <FamilyHeader />;
  let body;
  switch (kind) {
    case "signin-failed":
      body = <SignedOutView busy={false} failed onSignIn={noop} onHaveCode={noop} />;
      break;
    case "create":
      header = <FamilyHeader>{who}</FamilyHeader>;
      body = <CreateView busy={false} error={null} onCreate={noop} />;
      break;
    case "code":
      header = <FamilyHeader>{who}</FamilyHeader>;
      body = (
        <GuardianView family={{ ...FAMILY, members: [OWNER], labels: {} }} alerts={[]} alertsLoaded freshIds={new Set()} offline={false} now={now}
          code={code.code} codeExpiresAt={code.expiresAtMs} codeBusy={false} onNewCode={noop} onRemove={noop} />
      );
      break;
    case "dashboard":
    case "offline":
    case "remove":
      header = <FamilyHeader>{who}</FamilyHeader>;
      body = (
        <GuardianView family={FAMILY} alerts={sampleAlerts(now)} alertsLoaded freshIds={new Set(kind === "dashboard" ? ["ex1"] : [])} offline={kind === "offline"}
          now={now} code={code.code} codeExpiresAt={code.expiresAtMs} codeBusy={false} onNewCode={noop} onRemove={() => setRemoveOpen(true)} />
      );
      break;
    case "empty":
      header = <FamilyHeader>{who}</FamilyHeader>;
      body = (
        <GuardianView family={FAMILY} alerts={[]} alertsLoaded freshIds={new Set()} offline={false} now={now}
          code={code.code} codeExpiresAt={code.expiresAtMs} codeBusy={false} onNewCode={noop} onRemove={noop} />
      );
      break;
    case "join":
    case "bad-code":
      body = (
        <div className="fam-intro">
          <JoinFlow api={fakeApi(kind === "bad-code")} onCancel={noop} onJoined={noop} />
        </div>
      );
      break;
    case "consent":
      body = (
        <div className="fam-intro">
          <JoinFlow api={fakeApi()} onCancel={noop} onJoined={noop} initial={{ code: "K7Q4MP", info: CODE_INFO }} />
        </div>
      );
      break;
    case "joined":
    case "paused":
      body = <DeviceView familyName="Khan family" label="Ammi’s laptop" alertsEnabled={on} justJoined={kind === "joined"} onToggle={setOn} onLeave={noop} />;
      break;
    case "error":
      body = <FamilyError onBack={noop} />;
      break;
    default:
      body = <SignedOutView busy={false} failed={false} onSignIn={noop} onHaveCode={noop} />;
  }

  return (
    <div className="page fam">
      {header}
      {body}
      <ConfirmDialog
        open={removeOpen}
        title="Remove Ammi’s laptop?"
        body="It will stop sending alerts to this family circle."
        confirmLabel="Remove laptop"
        cancelLabel="Keep it"
        onCancel={() => setRemoveOpen(false)}
        onConfirm={() => setRemoveOpen(false)}
      />
    </div>
  );
}
