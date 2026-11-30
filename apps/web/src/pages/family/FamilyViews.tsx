import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { alertTimePhrase, formatJoinCode, labelsFor, type AlertSite, type UiLang } from "@scamshield/core";
import { translate, useI18n, type StringKey } from "../../i18n";
import { Button } from "../../components/Button";
import { CheckIcon, CloudIcon, LaptopIcon, PeopleIcon } from "../../components/Icons";
import { MaskedText } from "../../components/MaskedText";
import { EmptyState } from "../../components/States";
import { Toggle } from "../../components/Toggle";
import {
  FAMILY_NAME_MAX,
  JOIN_ERROR_COPY,
  SITE_NAME,
  cleanDeviceLabel,
  cleanFamilyName,
  linkedLaptops,
  type FamilyAlert,
  type FamilyDoc,
  type JoinCodeInfo,
  type JoinError,
} from "../../lib/familyDocs";

/** "ur" when Arabic-script letters are more than half the letters, so screen readers pick an Urdu voice (QA6-P1-05). */
function urduLang(text: string): "ur" | undefined {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const arabic = text.match(/\p{Script=Arabic}/gu)?.length ?? 0;
  return letters > 0 && arabic * 2 > letters ? "ur" : undefined;
}

/** Copy keys (i18n/strings.ts). */
export const FAMILY_COPY = {
  title: "nav.family",
  sub: "fam.sub",
  signInFailed: "fam.signInFailed",
  noAlerts: "fam.noAlerts",
  whatToDo: "fam.whatToDo",
  offline: "fam.offline",
  error: "fam.error",
} as const satisfies Record<string, StringKey>;

const JOIN_ERROR_KEY: Record<JoinError, StringKey> = {
  bad_code: "fam.errBadCode",
  expired: "fam.errBadCode",
  denied: "fam.errBadCode",
  full: "fam.errFull",
  offline: "fam.errOffline",
};

const tz = () => -new Date().getTimezoneOffset();
const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Core's "at 10:42" / "yesterday at 10:42" / "on 12 Nov at 10:42", in the UI language ("10:42 بجے" …). */
export function timePhrase(caughtAtMs: number, now: number, lang: UiLang): string {
  const en = alertTimePhrase(caughtAtMs, now, tz());
  if (lang === "en") return en;
  let m = /^at (\d\d:\d\d)$/.exec(en);
  if (m) return translate(lang, "fam.timeAt", { hm: m[1] });
  m = /^yesterday at (\d\d:\d\d)$/.exec(en);
  if (m) return translate(lang, "fam.timeYesterday", { hm: m[1] });
  m = /^on (\d+) (\w+) at (\d\d:\d\d)$/.exec(en);
  if (m) {
    const i = EN_MONTHS.indexOf(m[2]);
    const month = i >= 0 ? translate(lang, "time.months").split(",")[i] : m[2];
    return translate(lang, "fam.timeOn", { d: m[1], m: month, hm: m[3] });
  }
  return en;
}

// ---------------------------------------------------------------------------------------------
// Small pieces

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<Element | null>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      returnTo.current = document.activeElement;
      d.showModal();
      cancelRef.current?.focus();
    }
    if (!open && d.open) {
      d.close();
      (returnTo.current as HTMLElement | null)?.focus?.();
    }
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="fam-dialog"
      aria-labelledby={`${id}-t`}
      aria-describedby={`${id}-b`}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      <h2 id={`${id}-t`}>{title}</h2>
      <p id={`${id}-b`}>{body}</p>
      <div className="fam-dialog-acts">
        <Button variant="ghost" className="danger" onClick={onConfirm}>
          {confirmLabel}
        </Button>
        <Button ref={cancelRef} onClick={onCancel}>
          {cancelLabel}
        </Button>
      </div>
    </dialog>
  );
}

function OfflineBanner() {
  const { t } = useI18n();
  return (
    <p className="fam-banner" role="status">
      {t(FAMILY_COPY.offline)}
    </p>
  );
}

function ProvenanceTag({ alert }: { alert: FamilyAlert }) {
  const { t } = useI18n();
  if (alert.source === "on-device")
    return (
      <span className="tag local">
        <LaptopIcon />
        {t("fam.checkedOn", { label: alert.deviceLabel })}
      </span>
    );
  if (alert.source === "cloud")
    return (
      <span className="tag cloud">
        <CloudIcon />
        {t("source.cloud")}
      </span>
    );
  return <span className="tag neutral">{t("source.rules")}</span>;
}

/** The alert headline from core labelsFor(lang): "Ammi’s laptop blocked a fake prize message at 10:42". */
export function alertSentence(a: FamilyAlert, now: number, lang: UiLang = "en"): string {
  return labelsFor(lang).alertHeadline(a.deviceLabel, a.category, a.action, timePhrase(a.caughtAtMs, now, lang));
}

export function AlertRow({ alert, newest, fresh, now }: { alert: FamilyAlert; newest: boolean; fresh: boolean; now: number }) {
  const { t, lang } = useI18n();
  const time = timePhrase(alert.caughtAtMs, now, lang);
  // English: "<label> blocked a … message" then the time; Urdu: the whole headline (the time sits inside it).
  const head = lang === "en" ? labelsFor("en").alertHeadline(alert.deviceLabel, alert.category, alert.action, "") : alertSentence(alert, now, lang);
  return (
    <li className={`fam-alert${newest ? " newest" : ""}${fresh ? " fresh" : ""}`}>
      <div className="fam-alert-top">
        <span className="tag red">{t("fam.scamTag")}</span>
        <p className="fam-alert-head">
          {lang === "en" ? (
            <>
              {head} <time dateTime={new Date(alert.caughtAtMs).toISOString()}>{time}</time>
            </>
          ) : (
            head
          )}
        </p>
      </div>
      <span className="vh">{t("fam.snippet")}</span>
      <div className="fam-snippet" dir="auto" lang={urduLang(alert.maskedSnippet)}>
        <MaskedText text={alert.maskedSnippet} />
      </div>
      <div className="fam-alert-meta">
        <span>{alert.site === "web" ? t("fam.siteWeb") : (SITE_NAME[alert.site as AlertSite] ?? "ScamShield")}</span>
        <ProvenanceTag alert={alert} />
      </div>
      {newest && <p className="fam-todo">{t(FAMILY_COPY.whatToDo)}</p>}
    </li>
  );
}

// ---------------------------------------------------------------------------------------------
// Signed out / create

export function SignedOutView({
  busy,
  failed,
  onSignIn,
  onHaveCode,
  onExample,
}: {
  busy: boolean;
  failed: boolean;
  onSignIn: () => void;
  onHaveCode: () => void;
  onExample?: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="fam-intro">
      <div className="fam-card">
        <h2>{t("fam.watchTitle")}</h2>
        <ol className="fam-howto">
          <li>
            <span className="n" aria-hidden="true">1</span>
            <span>{t("fam.how1")}</span>
          </li>
          <li>
            <span className="n" aria-hidden="true">2</span>
            <span>{t("fam.how2")}</span>
          </li>
          <li>
            <span className="n" aria-hidden="true">3</span>
            <span>{t("fam.how3")}</span>
          </li>
        </ol>
        <div className="fam-acts">
          <Button onClick={onSignIn} disabled={busy} aria-label={t("fam.signIn")}>
            <GoogleMark />
            {busy ? t("fam.signingIn") : t("fam.signIn")}
          </Button>
          <Button variant="text" onClick={onHaveCode}>
            {t("fam.haveCode")}
          </Button>
        </div>
        {onExample && (
          <p className="fam-example-link">
            {t("fam.notReady")}{" "}
            <Button variant="text" size="sm" onClick={onExample}>
              {t("fam.seeExample")}
            </Button>
          </p>
        )}
        {failed && (
          <p className="fam-error" role="alert">
            {t(FAMILY_COPY.signInFailed)}
          </p>
        )}
      </div>
      <SharedList />
    </div>
  );
}

/** Plain monochrome "G" mark (no brand colours, per the design system's quiet rule). */
function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
      <path d="M20 12.2h-7.5M20 12.2a8 8 0 1 1-2.4-5.7" />
    </svg>
  );
}

function SharedList() {
  const { t } = useI18n();
  return (
    <aside className="fam-card fam-shared" aria-labelledby="fam-shared-h">
      <h2 id="fam-shared-h">{t("fam.seesTitle")}</h2>
      <ul className="fam-checks">
        <li>
          <CheckIcon />
          {t("fam.sees1")}
        </li>
        <li>
          <CheckIcon />
          {t("fam.sees2")}
        </li>
        <li>
          <CheckIcon />
          {t("fam.sees3")}
        </li>
      </ul>
      <p>{t("fam.seesNever")}</p>
    </aside>
  );
}

export function CreateView({ busy, error, onCreate }: { busy: boolean; error: string | null; onCreate: (name: string) => void }) {
  const [name, setName] = useState("");
  const { t } = useI18n();
  const valid = !!cleanFamilyName(name);
  return (
    <div className="fam-intro">
      <form
        className="fam-card"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (valid) onCreate(name);
        }}
      >
        <h2>{t("fam.createTitle")}</h2>
        <label className="fam-field" htmlFor="fam-name">
          {t("fam.nameLabel")}
        </label>
        <input
          id="fam-name"
          className="fam-input"
          dir="auto"
          placeholder={t("fam.namePlaceholder")}
          maxLength={FAMILY_NAME_MAX}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="off"
        />
        <div className="fam-acts">
          <Button type="submit" disabled={!valid || busy}>
            {busy ? t("fam.creating") : t("fam.create")}
          </Button>
        </div>
        {error && (
          <p className="fam-error" role="alert">
            {error}
          </p>
        )}
      </form>
      <SharedList />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Guardian dashboard

export function CodeCard({
  code,
  expiresAtMs,
  busy,
  onNewCode,
  prominent,
  example,
}: {
  code: string | null;
  expiresAtMs: number | null;
  busy: boolean;
  onNewCode: () => void;
  prominent?: boolean;
  /** Example dashboard: show the code but no actions (it isn't a real code). */
  example?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const { t } = useI18n();
  const valid = !!code && !!expiresAtMs && expiresAtMs > Date.now();
  async function copy() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(formatJoinCode(code));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }
  return (
    <section className={`fam-card fam-code${prominent ? " prominent" : ""}`} aria-labelledby="fam-code-h">
      <h2 id="fam-code-h">{t("fam.linkTitle")}</h2>
      <ol className="fam-steps">
        <li>{t("fam.link1")}</li>
        <li>{t("fam.link2")}</li>
        <li>{t("fam.link3")}</li>
      </ol>
      {valid ? (
        <>
          <p className="fam-code-value" dir="ltr" aria-label={t("fam.codeAria", { code: code!.split("").join(" ") })}>
            {formatJoinCode(code!)}
          </p>
          <p className="fam-code-note">{example ? t("fam.exampleCode") : t("fam.code24")}</p>
        </>
      ) : (
        <p className="fam-code-note">{t("fam.makeCodeNote")}</p>
      )}
      {!example && (
      <div className="fam-acts">
        {valid && (
          <Button size="sm" onClick={() => void copy()}>
            {copied ? t("fam.copied") : t("fam.copy")}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onNewCode} disabled={busy}>
          {busy ? t("fam.making") : t("fam.newCode")}
        </Button>
      </div>
      )}
      <p className="vh" role="status" aria-live="polite">
        {copied ? t("fam.codeCopied") : ""}
      </p>
    </section>
  );
}

export function GuardianView({
  family,
  alerts,
  alertsLoaded,
  freshIds,
  offline,
  now,
  code,
  codeExpiresAt,
  codeBusy,
  onNewCode,
  onRemove,
  example,
}: {
  family: FamilyDoc;
  alerts: FamilyAlert[];
  alertsLoaded: boolean;
  freshIds: Set<string>;
  offline: boolean;
  now: number;
  code: string | null;
  codeExpiresAt: number | null;
  codeBusy: boolean;
  onNewCode: () => void;
  onRemove: (uid: string, label: string) => void;
  /** Read-only example dashboard with invented data. */
  example?: boolean;
}) {
  const laptops = linkedLaptops(family);
  const { t, lang } = useI18n();
  const newestFresh = alerts.find((a) => freshIds.has(a.id));
  return (
    <div className="fam-dash">
      <section className="fam-main" aria-labelledby="fam-alerts-h">
        {offline && <OfflineBanner />}
        <h2 id="fam-alerts-h" className="fam-section-h">
          {t("fam.alerts")}
        </h2>
        {laptops.length === 0 ? (
          <CodeCard code={code} expiresAtMs={codeExpiresAt} busy={codeBusy} onNewCode={onNewCode} prominent example={example} />
        ) : !alertsLoaded ? (
          <div className="fam-card fam-loading" aria-busy="true">
            {t("fam.loadingAlerts")}
          </div>
        ) : alerts.length === 0 ? (
          <EmptyState icon={<CheckIcon />} title={t("fam.noScamsTitle")}>
            <p>{t(FAMILY_COPY.noAlerts)}</p>
          </EmptyState>
        ) : (
          <ol className="fam-alerts" aria-label={t("fam.alerts")}>
            {alerts.map((a, i) => (
              <AlertRow key={a.id} alert={a} newest={i === 0} fresh={freshIds.has(a.id)} now={now} />
            ))}
          </ol>
        )}
        <p className="vh" role="status" aria-live="polite">
          {newestFresh ? t("fam.newAlert", { sentence: alertSentence(newestFresh, now, lang) }) : ""}
        </p>
      </section>
      <aside className="fam-aside">
        <section className="fam-card" aria-labelledby="fam-laptops-h">
          <h2 id="fam-laptops-h">{t("fam.linked")}</h2>
          {laptops.length ? (
            <ul className="fam-laptops">
              {laptops.map((l) => (
                <li key={l.uid}>
                  <span className="fam-laptop-name">
                    <LaptopIcon />
                    {l.label}
                  </span>
                  {example ? (
                    <span className="fam-muted">{t("fam.sending")}</span>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => onRemove(l.uid, l.label)}>
                      {t("fam.remove")}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="fam-muted">{t("fam.noneYet")}</p>
          )}
        </section>
        {laptops.length > 0 && <CodeCard code={code} expiresAtMs={codeExpiresAt} busy={codeBusy} onNewCode={onNewCode} example={example} />}
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Protected laptop: join flow and joined state

export interface JoinApi {
  lookup: (code: string) => Promise<{ ok: true; code: string; info: JoinCodeInfo } | { ok: false; error: JoinError }>;
  join: (code: string, info: JoinCodeInfo, label: string) => Promise<{ ok: true } | { ok: false; error: JoinError }>;
}

export function JoinFlow({
  api,
  onCancel,
  onJoined,
  initial,
}: {
  api: JoinApi;
  onCancel: () => void;
  onJoined: (familyName: string) => void;
  /** Dev preview only: start on the consent step. */
  initial?: { code: string; info: JoinCodeInfo };
}) {
  const [step, setStep] = useState<"code" | "consent">(initial ? "consent" : "code");
  const [input, setInput] = useState("");
  const [found, setFound] = useState<{ code: string; info: JoinCodeInfo } | null>(initial ?? null);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<JoinError | null>(null);
  const headRef = useRef<HTMLHeadingElement>(null);
  const { t, L } = useI18n();

  useEffect(() => {
    headRef.current?.focus();
  }, [step]);

  async function lookup(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await api.lookup(input);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setFound({ code: r.code, info: r.info });
    setStep("consent");
  }

  async function join(e: FormEvent) {
    e.preventDefault();
    if (!found || !cleanDeviceLabel(label)) return;
    setBusy(true);
    setError(null);
    const r = await api.join(found.code, found.info, label);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onJoined(found.info.familyName);
  }

  if (step === "code")
    return (
      <form className="fam-card fam-join" onSubmit={(e) => void lookup(e)}>
        <h2 ref={headRef} tabIndex={-1}>
          {t("fam.joinTitle")}
        </h2>
        <label className="fam-field" htmlFor="fam-code-in">
          {t("fam.joinLabel")}
        </label>
        <input
          id="fam-code-in"
          className="fam-input fam-code-input"
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          maxLength={8}
          placeholder="K7Q-4MP"
          dir="ltr"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          aria-describedby={error ? "fam-join-err" : undefined}
        />
        {error && (
          <p id="fam-join-err" className="fam-error" role="alert">
            {JOIN_ERROR_KEY[error] ? t(JOIN_ERROR_KEY[error]) : JOIN_ERROR_COPY[error]}
          </p>
        )}
        <div className="fam-acts">
          <Button type="submit" disabled={busy || input.replace(/[\s-]/g, "").length < 6}>
            {busy ? t("fam.checking") : t("fam.continue")}
          </Button>
          <Button variant="ghost" onClick={onCancel}>
            {t("fam.notNow")}
          </Button>
        </div>
      </form>
    );

  const valid = !!cleanDeviceLabel(label);
  return (
    <form className="fam-card fam-join fam-consent" onSubmit={(e) => void join(e)}>
      <h2 ref={headRef} tabIndex={-1}>
        {t("fam.joinName", { name: found!.info.familyName })}
      </h2>
      <p>{t("fam.consentLead")}</p>
      <ul className="fam-checks">
        <li>
          <CheckIcon />
          {t("fam.sees1")}
        </li>
        <li>
          <CheckIcon />
          {t("fam.sees2")}
        </li>
        <li>
          <CheckIcon />
          {t("fam.consentTime")}
        </li>
        <li>
          <CheckIcon />
          {t("fam.consentName")}
        </li>
      </ul>
      <p>{t("fam.consentNever")}</p>
      <div className="fam-example" aria-label={t("fam.consentExampleAria")}>
        <p className="fam-alert-head">
          {L.alertHeadline(t("fam.consentExampleLabel"), "fake_prize", "blocked", t("fam.timeAt", { hm: "10:42" }))}
        </p>
        <div className="fam-snippet" dir="ltr">
          Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai…
        </div>
      </div>
      <label className="fam-field" htmlFor="fam-label">
        {t("fam.labelQ")}
      </label>
      <input
        id="fam-label"
        className="fam-input"
        dir="auto"
        placeholder={t("fam.labelPlaceholder")}
        maxLength={30}
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        autoComplete="off"
      />
      {error && (
        <p className="fam-error" role="alert">
          {JOIN_ERROR_KEY[error] ? t(JOIN_ERROR_KEY[error]) : JOIN_ERROR_COPY[error]}
        </p>
      )}
      <div className="fam-acts">
        <Button type="submit" disabled={!valid || busy}>
          {busy ? t("fam.joining") : t("fam.join")}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          {t("fam.notNow")}
        </Button>
      </div>
    </form>
  );
}

export function DeviceView({
  familyName,
  label,
  alertsEnabled,
  justJoined,
  onToggle,
  onLeave,
}: {
  familyName: string;
  label: string;
  alertsEnabled: boolean;
  justJoined: boolean;
  onToggle: (on: boolean) => void;
  onLeave: () => void;
}) {
  const { t, tx } = useI18n();
  return (
    <div className="fam-intro">
      <section className="fam-card fam-device" aria-labelledby="fam-dev-h">
        <h2 id="fam-dev-h">{t(justJoined ? "fam.nowIn" : "fam.isIn", { name: familyName })}</h2>
        <p>{tx("fam.callsIt", { label: <b>{label}</b> })}</p>
        <div className="fam-toggle">
          <Toggle
            checked={alertsEnabled}
            onChange={onToggle}
            label={t("fam.sendToggle")}
            description={alertsEnabled ? t("fam.sending") : t("fam.paused")}
          />
        </div>
        <div className="fam-acts">
          <Button variant="ghost" size="sm" onClick={onLeave}>
            {t("fam.leaveCircle")}
          </Button>
        </div>
      </section>
      <SharedList />
    </div>
  );
}

export function FamilyHeader({ children }: { children?: ReactNode }) {
  const { t } = useI18n();
  return (
    <header className="fam-head">
      <h1>{t(FAMILY_COPY.title)}</h1>
      <p className="sub">{t(FAMILY_COPY.sub)}</p>
      {children}
    </header>
  );
}

/** `blocked`: the server never answered while online (an ad blocker blocking Firestore, usually). */
export function FamilyError({ onBack, blocked = false }: { onBack: () => void; blocked?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="state-box card error fam-errbox" role="alert">
      <span className="state-icon">
        <PeopleIcon />
      </span>
      <h2>{t(blocked ? "fam.blockedTitle" : FAMILY_COPY.error)}</h2>
      {blocked && (
        <div className="state-body">
          <p>{t("fam.blockedHint")}</p>
        </div>
      )}
      <div className="state-acts">
        <Button size="sm" onClick={onBack}>
          {t(blocked ? "state.tryAgain" : "fam.back")}
        </Button>
      </div>
    </div>
  );
}
