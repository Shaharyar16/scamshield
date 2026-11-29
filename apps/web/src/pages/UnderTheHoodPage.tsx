// /under-the-hood: makes the hybrid routing visible for judges. Spec: docs/features/under-the-hood.md.
// Reads the masked-only check log (lib/checkLog.ts), live across tabs.
import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "react-router";
import { PROMPT_VERSION } from "@scamshield/core";
import { Button } from "../components/Button";
import { ChevronIcon, CloudIcon, DownloadIcon, LaptopIcon } from "../components/Icons";
import { MaskedText } from "../components/MaskedText";
import { PageHeader } from "../components/PageHeader";
import { SourceTag } from "../components/SourceTag";
import { Stamp, variantFor } from "../components/Stamp";
import { useOnline } from "../hooks/useCheckSession";
import { useModelStatus } from "../hooks/useModelStatus";
import { appCheckMode } from "../lib/firebase";
import { useConfig } from "../lib/config";
import { clearCheckLog, getCheckLog, logStorageAvailable, subscribeCheckLog, type CheckLogEntry } from "../lib/checkLog";
import { startCheck, startOpinion, getSession } from "../lib/checkSession";
import { refreshRemoteConfig, useRemoteConfig, type RemoteKey, type RemoteSnapshot } from "../lib/remoteConfig";
import { EXAMPLES } from "../lib/examples";
import { readSettings } from "../lib/settings";
import { VERDICT_STAMP, formatLatency, shownVerdict, utf8Bytes } from "../lib/verdictLabels";
import "./under-the-hood.css";

const SAMPLES = {
  ordinary: "ok see you at 5", // fixture n01
  scam: EXAMPLES.find((e) => e.id === "s03")!.text,
  family: EXAMPLES.find((e) => e.id === "s04")!.text,
};

const STEP_NAME = ["Quick check", "Verdict", "Second opinion"] as const;

function useCheckLog() {
  return useSyncExternalStore(subscribeCheckLog, getCheckLog, getCheckLog);
}

const FAILED_LABEL: Record<string, string> = {
  quota: "Failed (daily limit)",
  busy: "Failed (busy)",
  privacy: "Stopped by the guard",
  cloud: "Failed",
  offline: "Failed (offline)",
};

function fmtSize(n: number) {
  return n < 1000 ? `${n} bytes` : `${(n / 1000).toFixed(1)} KB`;
}

/**
 * QA2W-P2-05: /check counts the masked message; the log counted the whole prompt. Show both, message first,
 * so the two pages agree on the number a judge compares.
 */
function SentCell({ e }: { e: CheckLogEntry }) {
  const total = sentBytes(e);
  if (total === 0) return <>Nothing sent</>;
  const msg = e.maskedPayload ? utf8Bytes(e.maskedPayload) : null;
  if (msg === null) return <>{fmtSize(total)}, masked</>;
  return (
    <>
      {fmtSize(msg)} of the message, masked
      <span className="sent-total">{fmtSize(total)} prompt in all</span>
    </>
  );
}

/** Screenshot checks are logged as ordinary checks; the image adapter gives them away. */
function isScreenshotEntry(e: CheckLogEntry): boolean {
  return e.calls.some((c) => c.adapter === "runOnDeviceImage");
}

function sentBytes(e: CheckLogEntry): number {
  const fromCalls = e.calls.reduce((s, c) => s + (c.bytesSent ?? 0), 0);
  if (fromCalls) return fromCalls;
  return e.maskedPayload ? utf8Bytes(e.maskedPayload) : 0;
}

function timeOf(at: number) {
  return new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export default function UnderTheHoodPage() {
  const log = useCheckLog();
  const online = useOnline();
  const persisted = useMemo(() => logStorageAvailable(), []);
  const checks = log.filter((e) => e.kind === "check");
  const counts = {
    device: checks.filter((e) => e.source === "on-device").length,
    cloud: checks.filter((e) => e.source === "cloud").length,
    rules: checks.filter((e) => e.source === "rules").length,
  };
  // QA2W-P2-06: every request that actually left this laptop (verdicts and second opinions), not just final sources.
  const cloudRequests = log.reduce((n, e) => n + e.calls.filter((c) => (c.bytesSent ?? 0) > 0).length, 0);
  const opinions = log.filter((e) => e.kind === "second-opinion" && !e.failed).length;

  // Polite announcement for new rows, at most once every 3 s.
  const [announce, setAnnounce] = useState("");
  const lastId = useRef(log[0]?.id);
  const lastAt = useRef(0);
  useEffect(() => {
    const top = log[0];
    if (!top || top.id === lastId.current) return;
    lastId.current = top.id;
    if (Date.now() - lastAt.current < 3000) return;
    lastAt.current = Date.now();
    const where = top.source === "on-device" ? "checked on this laptop" : top.source === "cloud" ? "checked in the cloud, masked" : "quick check only";
    setAnnounce(`New ${top.kind === "second-opinion" ? "second opinion" : "check"}: ${VERDICT_STAMP[shownVerdict(top.verdict, isScreenshotEntry(top))]}, ${where}, ${formatLatency(top.latencyMs)}.`);
  }, [log]);

  return (
    <div className="page uth">
      <PageHeader title="Under the hood">
        Every check, step by step: what ran, where it ran, and exactly what left this laptop. The log shows checks from
        this browser and is kept only on this laptop.
      </PageHeader>
      <p className="vh" role="status" aria-live="polite">
        {announce}
      </p>

      {!online && (
        <p className="uth-banner" role="status">
          You&rsquo;re offline. Checks still run on this laptop; cloud steps will show as skipped.
        </p>
      )}

      <div className="uth-cards">
        <ModelCard />
        <AppCheckCard />
        <section className="uth-card" aria-labelledby="c-session">
          <h2 id="c-session">This browser</h2>
          <p className="big-num">
            {checks.length} <span>{checks.length === 1 ? "check" : "checks"}</span>
          </p>
          <div className="split" aria-hidden="true">
            {checks.length > 0 && (
              <>
                <i className="s-dev" style={{ width: `${(counts.device / checks.length) * 100}%` }} />
                <i className="s-cloud" style={{ width: `${(counts.cloud / checks.length) * 100}%` }} />
                <i className="s-rules" style={{ width: `${(counts.rules / checks.length) * 100}%` }} />
              </>
            )}
          </div>
          <p className="split-key">
            <b>{counts.device}</b> checked on this laptop &middot; <b>{counts.cloud}</b> in the cloud, masked &middot;{" "}
            <b>{counts.rules}</b> quick check only
          </p>
          <p className="split-key">
            <b>{cloudRequests}</b> {cloudRequests === 1 ? "request" : "requests"} to Gemini in the cloud, all masked
            {opinions > 0 ? (
              <>
                {" "}
                (<b>{opinions}</b> {opinions === 1 ? "second opinion" : "second opinions"})
              </>
            ) : null}
          </p>
        </section>
        {/* Full-width row: seven keys would make this card twice as tall as the others (QA5). */}
        <ConfigCard />
      </div>

      <HowItWorks />

      <Samples />

      <section className="uth-log" aria-labelledby="log-title">
        <div className="uth-log-head">
          <h2 id="log-title">Recent checks from this browser</h2>
          {log.length > 0 && <ClearLog />}
        </div>
        {!persisted && (
          <p className="uth-note">This log can&rsquo;t be saved in this browser window, so it only shows checks from this tab.</p>
        )}
        {log.length === 0 ? (
          <p className="uth-empty">
            No checks yet in this browser. Run a sample above, or <Link to="/check">check a message</Link>.
          </p>
        ) : (
          <LogTable entries={log} />
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------

function ModelCard() {
  const m = useModelStatus();
  const settings = readSettings();
  const pct = m.progress === null ? null : Math.round(m.progress * 100);
  const promptApi = typeof (globalThis as { LanguageModel?: unknown }).LanguageModel !== "undefined";
  const chrome = /Chrome\/(\d+)/.exec(navigator.userAgent)?.[1];
  return (
    <section className="uth-card" aria-labelledby="c-model">
      <h2 id="c-model">Gemini Nano on this laptop</h2>
      {m.status === "checking" && <p>Checking&hellip;</p>}
      {m.status === "available" && (
        <>
          <SourceTag source="on-device" label="Ready" />
          <p>Gemini Nano is ready. Messages are checked on this laptop.</p>
        </>
      )}
      {m.status === "downloading" && (
        <>
          <p className="dl-pct">{pct === null ? "Downloading" : `Downloading ${pct}%`}</p>
          <div className="uth-prog" role="progressbar" aria-label="Gemini Nano download" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}>
            <i style={{ width: `${pct ?? 30}%` }} className={pct === null ? "indet" : undefined} />
          </div>
          <p>
            {settings.cloudWhileDownloading
              ? "Until it’s ready, checks use the cloud with numbers and recognised names masked."
              : "Until it’s ready, checks use the quick check only."}
          </p>
        </>
      )}
      {m.status === "downloadable" && (
        <>
          <p>Gemini Nano hasn&rsquo;t been downloaded on this laptop yet.</p>
          <Button size="sm" variant="ghost" icon={<DownloadIcon />} onClick={() => void m.startDownload()}>
            Download Gemini Nano
          </Button>
          {m.error && <p className="uth-note">{m.error}</p>}
        </>
      )}
      {m.status === "unavailable" && (
        <>
          <p>Gemini Nano isn&rsquo;t available in this browser.</p>
          <p className="uth-detail">
            Prompt API: {promptApi ? "found" : "not found"}.{chrome ? ` Chrome ${chrome}.` : ""}
          </p>
        </>
      )}
      <p className="uth-detail">
        Checked with <code>LanguageModel.availability()</code>, every 5 s while downloading.
      </p>
    </section>
  );
}

function AppCheckCard() {
  const config = useConfig();
  const label =
    appCheckMode === "recaptcha-enterprise"
      ? "reCAPTCHA Enterprise"
      : appCheckMode === "debug"
        ? "Debug provider (development build)"
        : "Off in this build";
  const detail =
    appCheckMode === "recaptcha-enterprise"
      ? "Every Firebase AI Logic request carries an App Check token, so only this app can call Gemini through our project."
      : appCheckMode === "debug"
        ? "This development build uses a registered App Check debug token. The hosted build uses reCAPTCHA Enterprise when a site key is set."
        : "No App Check site key was set for this build, so requests carry no App Check token.";
  return (
    <section className="uth-card" aria-labelledby="c-appcheck">
      <h2 id="c-appcheck">App Check</h2>
      <p className="kv-strong">{label}</p>
      <p>{detail}</p>
      {/* When both Remote Config names are the same model, the fallback sentence would mean nothing (QA3-P2-13). */}
      {config.cloudModelFast === config.cloudModelDeep ? (
        <p className="uth-detail">
          Cloud models: masked verdicts and second opinions both use <code>{config.cloudModelFast}</code>.
        </p>
      ) : (
        <p className="uth-detail">
          Cloud models: <code>{config.cloudModelFast}</code> (masked verdicts), <code>{config.cloudModelDeep}</code> (second opinions). If one is
          over its daily limit, we try the other once.
        </p>
      )}
    </section>
  );
}

function relTime(ms: number, now: number): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return m === 1 ? "1 minute ago" : `${m} minutes ago`;
  const h = Math.round(m / 60);
  if (h < 24) return h === 1 ? "1 hour ago" : `${h} hours ago`;
  return new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** Status line copy (remote-config.md §2). */
function rcStatusLine(rc: RemoteSnapshot, now: number): string {
  const when = rc.fetchedAt ? relTime(rc.fetchedAt, now) : null;
  switch (rc.status) {
    case "fetching":
      return "Fetching the latest values…";
    case "success":
      return when ? `Last fetched ${when}.` : "Using built-in defaults. We’ll fetch the latest values when you’re online.";
    case "failure":
      return `Couldn’t fetch the latest values. Using ${when ? `values fetched ${when}` : "built-in defaults"}.`;
    case "throttle":
      return "Values were fetched less than a minute ago. Try again shortly.";
    default:
      return "Using built-in defaults. We’ll fetch the latest values when you’re online.";
  }
}

function ConfigCard() {
  const rc = useRemoteConfig();
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [rc]);
  const v = rc.values;
  const rows: Array<[RemoteKey, string]> = [
    ["escalation_threshold", String(v.escalationThreshold)],
    ["cloud_escalation_enabled", String(v.cloudEscalationEnabled)],
    ["scam_keywords_extra", JSON.stringify(v.scamKeywordsExtra)],
    ["prompt_version", v.promptVersion],
    ["community_enabled", String(v.communityEnabled)],
    ["cloud_model_fast", v.cloudModelFast],
    ["cloud_model_deep", v.cloudModelDeep],
  ];
  return (
    <section className="uth-card rc-card" aria-labelledby="c-rc">
      <h2 id="c-rc">Remote Config</h2>
      <p className="rc-status" role="status">
        {rcStatusLine(rc, now)}
      </p>
      <dl className="rc-list">
        {rows.map(([k, val]) => (
          <div key={k}>
            <dt>
              <code>{k}</code>
            </dt>
            <dd>
              <code>{val}</code>
              <span className="rc-src">{rc.sources[k] === "remote" ? "From Remote Config" : "Built-in default"}</span>
            </dd>
          </div>
        ))}
      </dl>
      {v.promptVersion !== rc.activePromptVersion && (
        <p className="uth-detail">
          Remote Config asks for {v.promptVersion}. This build only has {rc.activePromptVersion}, so {rc.activePromptVersion} is in use.
        </p>
      )}
      <div className="rc-foot">
        <p className="uth-detail">{rc.realtime ? "Listening for changes: new values apply within seconds, no reload." : "New values apply on the next fetch."}</p>
        <Button
          variant="ghost"
          size="sm"
          className="rc-refresh"
          disabled={busy}
          aria-busy={busy || undefined}
          onClick={() => {
            setBusy(true);
            void refreshRemoteConfig().finally(() => setBusy(false));
          }}
        >
          Refresh values
        </Button>
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section className="uth-how" aria-labelledby="how-title">
      <h2 id="how-title">How the hybrid routing works</h2>
      <ol className="uth-stages">
        <li>
          <span className="n" aria-hidden="true">
            1
          </span>
          <div>
            <h3>Quick check, no model</h3>
            <p>
              <code>analyzeHeuristics()</code> scores links, money, urgency and requests for codes in a few milliseconds.
              Ordinary chat stops here with <code>source: &quot;rules&quot;</code>.
            </p>
          </div>
        </li>
        <li>
          <span className="n" aria-hidden="true">
            2
          </span>
          <div>
            <h3>Verdict, on this laptop when possible</h3>
            <p>
              If <code>LanguageModel.availability()</code> is <code>available</code>, the raw message goes only to a Firebase AI
              Logic model created with <code>InferenceMode.ONLY_ON_DEVICE</code>. The SDK throws instead of falling back, and
              the app also refuses any answer whose <code>inferenceSource</code> isn&rsquo;t on-device.
            </p>
            <p>
              Otherwise numbers and recognised names are masked first, and the masked text goes to <code>InferenceMode.PREFER_ON_DEVICE</code>.
              The SDK&rsquo;s <code>response.inferenceSource</code> tells us where it really ran. Structured output uses{" "}
              <code>responseConstraint</code> on-device and <code>responseJsonSchema</code> in the cloud.
            </p>
            <div className="uth-tags">
              <SourceTag source="on-device" label="ONLY_ON_DEVICE: raw text, never leaves" />
              <SourceTag source="cloud" label="PREFER_ON_DEVICE: masked text only" />
            </div>
          </div>
        </li>
        <li>
          <span className="n" aria-hidden="true">
            3
          </span>
          <div>
            <h3>Second opinion, only if needed</h3>
            <p>
              When the laptop isn&rsquo;t sure (below <code>escalation_threshold</code>), the message isn&rsquo;t in English, or you
              ask for &ldquo;Explain in detail&rdquo;, the masked text goes to <code>InferenceMode.ONLY_IN_CLOUD</code>. The real
              names and numbers are put back into the answer on this laptop.
            </p>
            <div className="uth-tags">
              <SourceTag source="cloud" label="ONLY_IN_CLOUD: masked text only" />
            </div>
          </div>
        </li>
      </ol>
      <p className="uth-detail">
        Every prompt that can reach the cloud passes two checks before it is sent: the core masking guard, and this app&rsquo;s
        tripwire, which refuses the call if any value the masker found is still in the prompt.
      </p>
    </section>
  );
}

function Samples() {
  const [running, setRunning] = useState<null | string>(null);
  const [done, setDone] = useState(false);
  // QA2W-P2-08: without Gemini Nano (and with "ask me first" on) the scam sample stops at the quick look.
  // Offer the masked cloud verdict as an explicit, separate click, like /check does.
  const [canSend, setCanSend] = useState(false);
  async function run(kind: keyof typeof SAMPLES, confirmed = false) {
    setRunning(kind);
    setDone(false);
    setCanSend(false);
    try {
      await startCheck(SAMPLES[kind], confirmed ? { userConfirmed: true } : {});
      const r = getSession()?.output?.result;
      if (kind === "scam" && !confirmed && r?.source === "rules" && r.reason === "cloud_not_allowed" && navigator.onLine) setCanSend(true);
      if (kind === "family" && getSession()?.output) await startOpinion({ userConfirmed: true });
    } finally {
      setRunning(null);
      setDone(true);
    }
  }
  return (
    <section className="uth-samples" aria-labelledby="samples-title">
      <h2 id="samples-title">Try a sample</h2>
      <p>Runs the real pipeline on an invented message. Each run adds a row to the log below.</p>
      <div className="uth-sample-row">
        <Button variant="ghost" size="sm" disabled={!!running} onClick={() => void run("ordinary")}>
          Run an ordinary message
        </Button>
        <Button variant="ghost" size="sm" disabled={!!running} onClick={() => void run("scam")}>
          Run a scam message
        </Button>
        {canSend && (
          <Button size="sm" disabled={!!running} onClick={() => void run("scam", true)} icon={<CloudIcon />}>
            Send the masked copy for a cloud verdict
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          disabled={!!running}
          onClick={() => void run("family")}
          icon={<CloudIcon />}
          aria-describedby="sample-family-hint"
        >
          Run a family emergency and explain it
        </Button>
        {running && (
          <span className="uth-running" role="status">
            Running&hellip;
          </span>
        )}
        {done && !running && <Link to="/check">Open it in Check a message</Link>}
      </div>
      {/* Kept out of the button label so the button fits a phone screen (QA3-P1-05). */}
      <p className="uth-sample-hint" id="sample-family-hint">
        The family emergency sample sends a masked, invented message to Gemini in the cloud.
      </p>
    </section>
  );
}

function ClearLog() {
  const [confirming, setConfirming] = useState(false);
  const [cleared, setCleared] = useState(false);
  if (cleared) return <span role="status">The log was cleared.</span>;
  if (!confirming)
    return (
      <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
        Clear log
      </Button>
    );
  return (
    <span className="uth-confirm">
      Clear the log in this browser?
      <Button size="sm" onClick={() => (clearCheckLog(), setCleared(true))}>
        Clear log
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
        Keep it
      </Button>
    </span>
  );
}

function modesOf(e: CheckLogEntry): string[] {
  return [...new Set(e.calls.map((c) => c.mode))];
}

function LogTable({ entries }: { entries: readonly CheckLogEntry[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <table className="uth-table">
      <thead>
        <tr>
          <th scope="col">Time</th>
          <th scope="col">Message</th>
          <th scope="col">Furthest step</th>
          <th scope="col">Where it ran</th>
          <th scope="col" className="col-mode">
            Mode
          </th>
          <th scope="col">Time taken</th>
          <th scope="col" className="col-sent">
            Sent
          </th>
        </tr>
      </thead>
      <tbody>
        {entries.map((e) => {
          const isOpen = open === e.id;
          const modes = modesOf(e);
          return (
            <Fragment key={e.id}>
              <tr className={isOpen ? "open" : undefined}>
                <td data-label="Time">
                  <button type="button" className="row-toggle" aria-expanded={isOpen} aria-controls={`d-${e.id}`} onClick={() => setOpen(isOpen ? null : e.id)}>
                    <ChevronIcon className={isOpen ? "rot" : undefined} />
                    <span>{timeOf(e.at)}</span>
                    <span className="vh"> details</span>
                  </button>
                  {now - e.at < 5000 && <span className="new-badge">New</span>}
                </td>
                <td className="col-msg" data-label="Message">
                  {e.preview ? <MaskedText text={e.preview} /> : <span className="muted">Not recorded</span>}
                </td>
                <td data-label="Furthest step">
                  <span className="step-cell">
                    {e.failed ? (
                      <span className="failed-pill">{FAILED_LABEL[e.failed] ?? "Failed"}</span>
                    ) : (
                      <Stamp variant={variantFor(shownVerdict(e.verdict, isScreenshotEntry(e)))} size="sm" />
                    )}
                    {STEP_NAME[e.stage]}
                  </span>
                </td>
                <td data-label="Where it ran">
                  <SourceTag source={e.source} label={e.source === "rules" ? "Quick check" : undefined} />
                </td>
                <td className="col-mode" data-label="Mode">
                  {modes.length ? modes.map((m) => <code key={m}>{m}</code>) : <span className="muted">No model</span>}
                </td>
                <td data-label="Time taken">{formatLatency(e.latencyMs)}</td>
                <td className="col-sent" data-label="Sent">
                  <SentCell e={e} />
                </td>
              </tr>
              {isOpen && (
                <tr className="detail-row" id={`d-${e.id}`}>
                  <td colSpan={7}>
                    <EntryDetail e={e} entries={entries} />
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

const REASON_TEXT: Record<string, string> = {
  ordinary: "Not needed: ordinary message",
  on_device_unavailable: "Off: Gemini Nano isn’t ready and cloud checks are paused",
  cloud_not_allowed: "Off: waiting for you to allow the cloud",
  model_error: "Failed: the model didn’t give a usable answer",
};

function EntryDetail({ e, entries }: { e: CheckLogEntry; entries: readonly CheckLogEntry[] }) {
  const opinion = e.kind === "check" ? entries.find((x) => x.parentId === e.id) : undefined;
  const threshold = e.threshold ?? 0.6;
  const steps: Array<{ reached: boolean; text: string }> = [
    { reached: true, text: `${(e.signals ?? []).length} signals` },
    e.kind === "second-opinion" || e.stage >= 1
      ? { reached: true, text: e.kind === "second-opinion" ? "See the check row" : e.source === "on-device" ? "On this laptop" : "In the cloud, masked" }
      : { reached: false, text: REASON_TEXT[e.reason ?? ""] ?? e.note ?? "Skipped" },
    e.kind === "second-opinion"
      ? { reached: true, text: "In the cloud, masked" }
      : opinion
        ? { reached: true, text: "See the second-opinion row" }
        : {
            reached: false,
            text:
              e.stage === 0
                ? "Not reached"
                : e.verdict === "safe"
                  ? "Not needed: looks safe"
                  : `Not needed: laptop was sure (${Math.round(e.confidence * 100)}%)`,
          },
  ];
  const sent = e.maskedPayload;
  const prompts = e.calls.filter((c) => c.prompt);
  const esc = e.escalation;
  return (
    <div className="detail">
      <ol className="pipe">
        {steps.map((s, i) => (
          <li key={i} className={s.reached ? "on" : "off"}>
            <b>
              {i + 1} {STEP_NAME[i]}
            </b>
            <span>{s.text}</span>
          </li>
        ))}
      </ol>

      {e.signals && e.signals.length > 0 && (
        <div className="chips" aria-label="Stage 0 signals">
          {e.signals.map((s) => (
            <code key={s} className="chip">
              {s}
            </code>
          ))}
        </div>
      )}

      {e.calls.length > 0 && (
        <ul className="calls">
          {e.calls.map((c, i) => (
            <li key={i}>
              <code>{c.adapter ?? "call"}</code> &middot; <code>{c.mode}</code> &middot; {c.inferenceSource ?? "unknown"} &middot;{" "}
              {c.ms} ms &middot; {c.bytesSent ? `${fmtSize(c.bytesSent)} prompt, masked` : "nothing sent"}
              {c.model ? (
                <>
                  {" "}
                  &middot; <code>{c.model}</code>
                </>
              ) : null}
              {!c.ok && <span className="failed"> &middot; Failed{c.error ? `: ${c.error}` : ""}</span>}
            </li>
          ))}
        </ul>
      )}

      {esc && (
        <p className="esc">
          {esc.reason === "user_asked"
            ? "You asked for a second opinion."
            : esc.reason === "language"
              ? "Escalated because the message isn’t in English (Gemini Nano works best with English)."
              : `Escalated because confidence ${Math.round((esc.confidence ?? 0) * 100)}% was below the threshold ${Math.round(esc.threshold * 100)}%.`}
        </p>
      )}

      {sent ? (
        <div className="box cloud">
          <div className="cap">
            <CloudIcon />
            {e.failed ? "Sent to Gemini (masked), no answer came back" : "Sent to Gemini (masked)"}
          </div>
          <MaskedText text={sent} />
          {prompts.length > 0 && (
            <details className="prompt-details">
              <summary>Show the full prompt</summary>
              {prompts.map((c, i) => (
                <pre key={i}>{c.prompt}</pre>
              ))}
            </details>
          )}
        </div>
      ) : (
        <div className="box local">
          <div className="cap">
            <LaptopIcon />
            Stayed on your laptop
          </div>
          Nothing left this laptop for this check.
        </div>
      )}

      <p className="meta">
        Prompt version {e.promptVersion ?? PROMPT_VERSION} &middot; Threshold {threshold} &middot; Gemini Nano was {e.availability ?? "unknown"}{" "}
        &middot; Model {e.calls.find((c) => c.model)?.model ?? (e.source === "on-device" ? "Gemini Nano" : e.source === "rules" ? "none" : "cloud")}
      </p>
    </div>
  );
}
