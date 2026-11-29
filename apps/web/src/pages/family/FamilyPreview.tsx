// DEV ONLY (FamilyPage renders this only when import.meta.env.DEV and ?preview=… is set): every /family state with
// invented sample data, for screenshots and QA while Google sign-in can't be completed unattended. No Firestore.
// ?preview=signed-out | signin-failed | create | code | dashboard | empty | offline | join | consent | bad-code | joined | paused | error | remove
import { useState } from "react";
import { Button } from "../../components/Button";
import type { FamilyAlert, FamilyDoc, JoinCodeInfo } from "../../lib/familyDocs";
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

const OWNER = "preview-owner";
const AMMI = "preview-ammi";
const ABBU = "preview-abbu";
const MIN = 60_000;

const FAMILY: FamilyDoc = {
  name: "Khan family",
  ownerUid: OWNER,
  members: [OWNER, AMMI, ABBU],
  labels: { [AMMI]: "Ammi’s laptop", [ABBU]: "Abbu’s laptop" },
  createdAtMs: Date.now() - 6 * 86_400_000,
};

function sampleAlerts(now: number): FamilyAlert[] {
  const a = (id: string, mins: number, x: Partial<FamilyAlert>): FamilyAlert => ({
    id,
    category: "fake_prize",
    maskedSnippet: "",
    deviceLabel: "Ammi’s laptop",
    site: "whatsapp",
    action: "blocked",
    source: "on-device",
    uid: AMMI,
    caughtAtMs: now - mins * MIN,
    createdAtMs: now - mins * MIN,
    ...x,
  });
  return [
    a("a1", 18, { maskedSnippet: "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai. CNIC aur 6-digit code reply karein…" }),
    a("a2", 26 * 60, {
      category: "family_emergency",
      maskedSnippet: "Abbu main [PERSON_1], mera naya number hai ye. Accident ho gaya hai, foran Rs 40,000 bhej dein [PHONE_1]…",
      deviceLabel: "Abbu’s laptop",
      uid: ABBU,
      source: "cloud",
    }),
    a("a3", 3 * 24 * 60, {
      category: "account_blocked",
      maskedSnippet: "Dear customer, your mobile wallet account will be BLOCKED in 2 hours. Update now: [link: wallet-verify-pk.top/…]",
      site: "gmail",
    }),
  ];
}

const CODE_INFO: JoinCodeInfo = { familyId: "preview", familyName: "Khan family", createdBy: OWNER, expiresAtMs: Date.now() + 20 * 3_600_000 };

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
        <GuardianView family={FAMILY} alerts={sampleAlerts(now)} alertsLoaded freshIds={new Set(kind === "dashboard" ? ["a1"] : [])} offline={kind === "offline"}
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
