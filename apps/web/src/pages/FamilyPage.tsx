// /family: Family circle (docs/features/family-circle.md). Guardian signs in with Google and watches masked alerts;
// a protected laptop joins with a code (stays anonymous) after a consent screen.
import { Suspense, lazy, useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { Button } from "../components/Button";
import { Skeleton } from "../components/States";
import {
  createFamily,
  joinFamily,
  leaveFamily,
  lookupCode,
  makeNewCode,
  removeLaptop,
  setAlertsEnabled,
  signInWithGoogle,
  signOutGoogle,
} from "../lib/family";
import { readLocalFamily } from "../lib/familyDocs";
import { ConfirmDialog, CreateView, DeviceView, FamilyError, FamilyHeader, GuardianView, JoinFlow, SignedOutView } from "./family/FamilyViews";
import { FamilyExample } from "./family/FamilyExample";
import { useFamily } from "./family/useFamily";
import { useI18n } from "../i18n";
import "./family/family.css";

// Dev only: every state with invented sample data (?preview=dashboard etc.). Not in the production bundle.
const FamilyPreview = import.meta.env.DEV ? lazy(() => import("./family/FamilyPreview").then((m) => ({ default: m.FamilyPreview }))) : null;

export default function FamilyPage() {
  const [params, setParams] = useSearchParams();
  const preview = import.meta.env.DEV ? params.get("preview") : null;
  // Shipped: a clearly labelled example dashboard with invented data (/family?example=1).
  if (params.get("example") === "1") return <FamilyExample onBack={() => setParams({})} />;
  if (preview && FamilyPreview)
    return (
      <Suspense fallback={null}>
        <FamilyPreview kind={preview} />
      </Suspense>
    );
  return <FamilyLive onExample={() => setParams({ example: "1" })} />;
}

function FamilyLive({ onExample }: { onExample: () => void }) {
  const f = useFamily();
  const { t } = useI18n();
  const [joining, setJoining] = useState(false);
  const [justJoined, setJustJoined] = useState(false);
  const [signing, setSigning] = useState(false);
  const [signFailed, setSignFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [code, setCode] = useState<{ code: string; expiresAtMs: number } | null>(null);
  const [codeBusy, setCodeBusy] = useState(false);
  const [removing, setRemoving] = useState<{ uid: string; label: string } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [alertsOn, setAlertsOn] = useState(() => readLocalFamily()?.alertsEnabled !== false);
  const [now, setNow] = useState(() => Date.now());

  // Keep "at 10:42" / "yesterday" fresh.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  // The join code is only known to the browser that made it (it can't be listed).
  useEffect(() => {
    const local = readLocalFamily();
    if (f.familyId && local?.familyId === f.familyId && local.code && local.codeExpiresAt) setCode({ code: local.code, expiresAtMs: local.codeExpiresAt });
  }, [f.familyId]);

  async function signIn() {
    setSigning(true);
    setSignFailed(false);
    // If the popup is closed, the SDK may not notice (Cross-Origin-Opener-Policy blocks window.closed). When this
    // window gets focus back and nothing resolved within 2 s, return the button to normal; a late success still
    // switches the page through the auth watcher.
    let settled = false;
    const onFocus = () =>
      setTimeout(() => {
        if (!settled) setSigning(false);
      }, 2000);
    window.addEventListener("focus", onFocus);
    const r = await signInWithGoogle();
    settled = true;
    window.removeEventListener("focus", onFocus);
    setSigning(false);
    if (!r.ok) setSignFailed(true);
  }

  async function create(name: string) {
    setCreating(true);
    setCreateError(null);
    try {
      const r = await createFamily(name);
      setCode({ code: r.code, expiresAtMs: r.expiresAtMs });
    } catch (e) {
      console.warn("Family: create failed", (e as { code?: string }).code ?? e);
      setCreateError(t("fam.createError"));
    } finally {
      setCreating(false);
    }
  }

  async function newCode() {
    if (!f.familyId || !f.family) return;
    setCodeBusy(true);
    try {
      setCode(await makeNewCode(f.familyId, f.family.name, code?.code));
    } catch (e) {
      console.warn("Family: new code failed", (e as { code?: string }).code ?? e);
    } finally {
      setCodeBusy(false);
    }
  }

  const email = f.user?.email;
  const signedInLine = f.view === "guardian" || f.view === "create" ? (
    <p className="fam-who">
      {email ? t("fam.signedInAs", { email }) : t("fam.signedInGoogle")}{" "}
      <Button variant="text" size="sm" onClick={() => void signOutGoogle()}>
        {t("fam.signOut")}
      </Button>
    </p>
  ) : null;

  let body;
  if (f.view === "loading") {
    body = (
      <div className="fam-intro" aria-busy="true">
        <div className="fam-card">
          <Skeleton width="50%" height={22} />
          <Skeleton width="90%" />
          <Skeleton width="80%" />
          <Skeleton shape="block" width={200} height={44} />
        </div>
      </div>
    );
  } else if (f.view === "error") {
    body = <FamilyError onBack={f.retry} blocked={f.blocked} />;
  } else if (f.view === "signed-out") {
    body = joining ? (
      <div className="fam-intro">
        <JoinFlow
          api={{ lookup: lookupCode, join: joinFamily }}
          onCancel={() => setJoining(false)}
          onJoined={() => {
            setJoining(false);
            setJustJoined(true);
            setAlertsOn(true);
          }}
        />
      </div>
    ) : (
      <SignedOutView busy={signing} failed={signFailed} onSignIn={() => void signIn()} onHaveCode={() => setJoining(true)} onExample={onExample} />
    );
  } else if (f.view === "create") {
    body = <CreateView busy={creating} error={createError} onCreate={(n) => void create(n)} />;
  } else if (f.view === "guardian" && f.family) {
    body = (
      <GuardianView
        family={f.family}
        alerts={f.alerts}
        alertsLoaded={f.alertsLoaded}
        freshIds={f.freshIds}
        offline={f.offline}
        now={now}
        code={code?.code ?? null}
        codeExpiresAt={code?.expiresAtMs ?? null}
        codeBusy={codeBusy}
        onNewCode={() => void newCode()}
        onRemove={(uid, label) => setRemoving({ uid, label })}
      />
    );
  } else if (f.view === "device" && f.family && f.user) {
    body = (
      <DeviceView
        familyName={f.family.name}
        label={f.family.labels[f.user.uid] ?? t("fam.thisLaptop")}
        alertsEnabled={alertsOn}
        justJoined={justJoined}
        onToggle={(on) => {
          setAlertsOn(on);
          setAlertsEnabled(on);
        }}
        onLeave={() => setLeaving(true)}
      />
    );
  }

  return (
    <div className="page fam">
      <FamilyHeader>{signedInLine}</FamilyHeader>
      {body}
      <ConfirmDialog
        open={!!removing}
        title={t("fam.removeTitle", { label: removing?.label ?? t("fam.thisLaptop") })}
        body={t("fam.removeBody")}
        confirmLabel={t("fam.removeConfirm")}
        cancelLabel={t("fam.keep")}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          const r = removing;
          setRemoving(null);
          if (r && f.familyId) void removeLaptop(f.familyId, r.uid).catch((e) => console.warn("Family: remove failed", e));
        }}
      />
      <ConfirmDialog
        open={leaving}
        title={t("fam.leaveTitle", { name: f.family?.name ?? t("fam.theCircle") })}
        body={t("fam.leaveBody")}
        confirmLabel={t("fam.leave")}
        cancelLabel={t("fam.stay")}
        onCancel={() => setLeaving(false)}
        onConfirm={() => {
          setLeaving(false);
          if (f.familyId) void leaveFamily(f.familyId).catch((e) => console.warn("Family: leave failed", e));
        }}
      />
    </div>
  );
}
