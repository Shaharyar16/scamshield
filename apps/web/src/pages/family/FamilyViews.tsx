import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { alertHeadline, alertTimePhrase, formatJoinCode, type AlertSite } from "@scamshield/core";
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

export const FAMILY_COPY = {
  title: "Family circle",
  sub: "Get a gentle alert when ScamShield catches a scam on a family member’s laptop. You’ll see the type of scam and a masked snippet, never their chats.",
  signInFailed: "Sign-in didn’t finish. Try again when you’re ready.",
  noAlerts: "No scams caught yet. When ScamShield catches one on a linked laptop, it shows up here straight away.",
  whatToDo: "What you can do: give them a call, check they didn’t reply or send money, and remind them never to share codes.",
  offline: "You’re offline. New alerts will appear when you’re back online.",
  error: "We couldn’t load your family circle. You may have been removed from it.",
} as const;

const tz = () => -new Date().getTimezoneOffset();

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
  return (
    <p className="fam-banner" role="status">
      {FAMILY_COPY.offline}
    </p>
  );
}

function ProvenanceTag({ alert }: { alert: FamilyAlert }) {
  if (alert.source === "on-device")
    return (
      <span className="tag local">
        <LaptopIcon />
        Checked on {alert.deviceLabel}
      </span>
    );
  if (alert.source === "cloud")
    return (
      <span className="tag cloud">
        <CloudIcon />
        Cloud, masked
      </span>
    );
  return <span className="tag neutral">Quick check, no AI</span>;
}

export function alertSentence(a: FamilyAlert, now: number): string {
  return alertHeadline(a.deviceLabel, a.category, a.action, alertTimePhrase(a.caughtAtMs, now, tz()));
}

export function AlertRow({ alert, newest, fresh, now }: { alert: FamilyAlert; newest: boolean; fresh: boolean; now: number }) {
  const time = alertTimePhrase(alert.caughtAtMs, now, tz());
  const head = alertHeadline(alert.deviceLabel, alert.category, alert.action, "");
  return (
    <li className={`fam-alert${newest ? " newest" : ""}${fresh ? " fresh" : ""}`}>
      <div className="fam-alert-top">
        <span className="tag red">Scam</span>
        <p className="fam-alert-head">
          {head} <time dateTime={new Date(alert.caughtAtMs).toISOString()}>{time}</time>
        </p>
      </div>
      <span className="vh">Masked snippet: </span>
      <div className="fam-snippet" dir="auto" lang={urduLang(alert.maskedSnippet)}>
        <MaskedText text={alert.maskedSnippet} />
      </div>
      <div className="fam-alert-meta">
        <span>{SITE_NAME[alert.site as AlertSite] ?? "ScamShield"}</span>
        <ProvenanceTag alert={alert} />
      </div>
      {newest && <p className="fam-todo">{FAMILY_COPY.whatToDo}</p>}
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
  return (
    <div className="fam-intro">
      <div className="fam-card">
        <h2>Watch over a parent’s laptop</h2>
        <ol className="fam-howto">
          <li>
            <span className="n" aria-hidden="true">1</span>
            <span>Sign in and create your family circle.</span>
          </li>
          <li>
            <span className="n" aria-hidden="true">2</span>
            <span>Give the code to your parent, or type it on their laptop.</span>
          </li>
          <li>
            <span className="n" aria-hidden="true">3</span>
            <span>When ScamShield catches a scam there, you see a short, masked alert here.</span>
          </li>
        </ol>
        <div className="fam-acts">
          <Button onClick={onSignIn} disabled={busy} aria-label="Sign in with Google">
            <GoogleMark />
            {busy ? "Signing in…" : "Sign in with Google"}
          </Button>
          <Button variant="text" onClick={onHaveCode}>
            I have a code from my family
          </Button>
        </div>
        {onExample && (
          <p className="fam-example-link">
            Not ready to sign in?{" "}
            <Button variant="text" size="sm" onClick={onExample}>
              See an example dashboard
            </Button>
          </p>
        )}
        {failed && (
          <p className="fam-error" role="alert">
            {FAMILY_COPY.signInFailed}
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
  return (
    <aside className="fam-card fam-shared" aria-labelledby="fam-shared-h">
      <h2 id="fam-shared-h">What your family sees</h2>
      <ul className="fam-checks">
        <li>
          <CheckIcon />
          The type of scam
        </li>
        <li>
          <CheckIcon />A short snippet with names and numbers hidden
        </li>
        <li>
          <CheckIcon />
          The time and the laptop’s name
        </li>
      </ul>
      <p>Never their chats, their contacts or messages that aren’t scams.</p>
    </aside>
  );
}

export function CreateView({ busy, error, onCreate }: { busy: boolean; error: string | null; onCreate: (name: string) => void }) {
  const [name, setName] = useState("");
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
        <h2>Create your family circle</h2>
        <label className="fam-field" htmlFor="fam-name">
          Name your family circle
        </label>
        <input
          id="fam-name"
          className="fam-input"
          placeholder="For example, Khan family"
          maxLength={FAMILY_NAME_MAX}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="off"
        />
        <div className="fam-acts">
          <Button type="submit" disabled={!valid || busy}>
            {busy ? "Creating…" : "Create family circle"}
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
      <h2 id="fam-code-h">Link a laptop</h2>
      <ol className="fam-steps">
        <li>1. On their laptop, install the ScamShield extension.</li>
        <li>2. Open ScamShield and choose Join a family circle.</li>
        <li>3. Type this code:</li>
      </ol>
      {valid ? (
        <>
          <p className="fam-code-value" aria-label={`Join code ${code!.split("").join(" ")}`}>
            {formatJoinCode(code!)}
          </p>
          <p className="fam-code-note">{example ? "Example code. It won’t link a real laptop." : "The code works for 24 hours."}</p>
        </>
      ) : (
        <p className="fam-code-note">Make a code to link a laptop. Each code works for 24 hours.</p>
      )}
      {!example && (
      <div className="fam-acts">
        {valid && (
          <Button size="sm" onClick={() => void copy()}>
            {copied ? "Copied" : "Copy code"}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onNewCode} disabled={busy}>
          {busy ? "Making a code…" : "Make a new code"}
        </Button>
      </div>
      )}
      <p className="vh" role="status" aria-live="polite">
        {copied ? "Code copied" : ""}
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
  const newestFresh = alerts.find((a) => freshIds.has(a.id));
  return (
    <div className="fam-dash">
      <section className="fam-main" aria-labelledby="fam-alerts-h">
        {offline && <OfflineBanner />}
        <h2 id="fam-alerts-h" className="fam-section-h">
          Alerts
        </h2>
        {laptops.length === 0 ? (
          <CodeCard code={code} expiresAtMs={codeExpiresAt} busy={codeBusy} onNewCode={onNewCode} prominent example={example} />
        ) : !alertsLoaded ? (
          <div className="fam-card fam-loading" aria-busy="true">
            Loading alerts…
          </div>
        ) : alerts.length === 0 ? (
          <EmptyState icon={<CheckIcon />} title="No scams caught yet">
            <p>{FAMILY_COPY.noAlerts}</p>
          </EmptyState>
        ) : (
          <ol className="fam-alerts" aria-label="Alerts">
            {alerts.map((a, i) => (
              <AlertRow key={a.id} alert={a} newest={i === 0} fresh={freshIds.has(a.id)} now={now} />
            ))}
          </ol>
        )}
        <p className="vh" role="status" aria-live="polite">
          {newestFresh ? `New alert: ${alertSentence(newestFresh, now)}.` : ""}
        </p>
      </section>
      <aside className="fam-aside">
        <section className="fam-card" aria-labelledby="fam-laptops-h">
          <h2 id="fam-laptops-h">Linked laptops</h2>
          {laptops.length ? (
            <ul className="fam-laptops">
              {laptops.map((l) => (
                <li key={l.uid}>
                  <span className="fam-laptop-name">
                    <LaptopIcon />
                    {l.label}
                  </span>
                  {example ? (
                    <span className="fam-muted">Sending alerts</span>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => onRemove(l.uid, l.label)}>
                      Remove
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="fam-muted">None yet. Use the code to link one.</p>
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
          Join a family circle
        </h2>
        <label className="fam-field" htmlFor="fam-code-in">
          Type the code your family member gave you.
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
          value={input}
          onChange={(e) => setInput(e.target.value)}
          aria-describedby={error ? "fam-join-err" : undefined}
        />
        {error && (
          <p id="fam-join-err" className="fam-error" role="alert">
            {JOIN_ERROR_COPY[error]}
          </p>
        )}
        <div className="fam-acts">
          <Button type="submit" disabled={busy || input.replace(/[\s-]/g, "").length < 6}>
            {busy ? "Checking…" : "Continue"}
          </Button>
          <Button variant="ghost" onClick={onCancel}>
            Not now
          </Button>
        </div>
      </form>
    );

  const valid = !!cleanDeviceLabel(label);
  return (
    <form className="fam-card fam-join fam-consent" onSubmit={(e) => void join(e)}>
      <h2 ref={headRef} tabIndex={-1}>
        Join {found!.info.familyName}?
      </h2>
      <p>When ScamShield catches a scam on this laptop, your family will see:</p>
      <ul className="fam-checks">
        <li>
          <CheckIcon />
          The type of scam
        </li>
        <li>
          <CheckIcon />A short snippet with names and numbers hidden
        </li>
        <li>
          <CheckIcon />
          The time
        </li>
        <li>
          <CheckIcon />
          This laptop’s name
        </li>
      </ul>
      <p>They will never see your chats, your contacts or messages that aren’t scams.</p>
      <div className="fam-example" aria-label="Example of what your family would see">
        <p className="fam-alert-head">Ammi’s laptop blocked a fake prize message at 10:42</p>
        <div className="fam-snippet">Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai…</div>
      </div>
      <label className="fam-field" htmlFor="fam-label">
        What should your family call this laptop?
      </label>
      <input
        id="fam-label"
        className="fam-input"
        placeholder="For example, Ammi’s laptop"
        maxLength={30}
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        autoComplete="off"
      />
      {error && (
        <p className="fam-error" role="alert">
          {JOIN_ERROR_COPY[error]}
        </p>
      )}
      <div className="fam-acts">
        <Button type="submit" disabled={!valid || busy}>
          {busy ? "Joining…" : "Join and send alerts"}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Not now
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
  return (
    <div className="fam-intro">
      <section className="fam-card fam-device" aria-labelledby="fam-dev-h">
        <h2 id="fam-dev-h">{justJoined ? `This laptop is now in the ${familyName} circle.` : `This laptop is in the ${familyName} circle.`}</h2>
        <p>
          Your family calls it <b>{label}</b>. When ScamShield catches a scam here, they get a short alert with names and numbers hidden.
        </p>
        <div className="fam-toggle">
          <Toggle
            checked={alertsEnabled}
            onChange={onToggle}
            label="Send alerts to my family"
            description={alertsEnabled ? "Sending alerts" : "Paused. Nothing is sent while paused."}
          />
        </div>
        <div className="fam-acts">
          <Button variant="ghost" size="sm" onClick={onLeave}>
            Leave family circle
          </Button>
        </div>
      </section>
      <SharedList />
    </div>
  );
}

export function FamilyHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="fam-head">
      <h1>{FAMILY_COPY.title}</h1>
      <p className="sub">{FAMILY_COPY.sub}</p>
      {children}
    </header>
  );
}

export function FamilyError({ onBack }: { onBack: () => void }) {
  return (
    <div className="state-box card error fam-errbox" role="alert">
      <span className="state-icon">
        <PeopleIcon />
      </span>
      <h2>{FAMILY_COPY.error}</h2>
      <div className="state-acts">
        <Button size="sm" onClick={onBack}>
          Back to family circle
        </Button>
      </div>
    </div>
  );
}
