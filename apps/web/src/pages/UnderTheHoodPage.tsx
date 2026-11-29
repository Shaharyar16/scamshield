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
import { shownVerdict, utf8Bytes } from "../lib/verdictLabels";
import { translate, useI18n, type StringKey } from "../i18n";
import type { UiLang } from "@scamshield/core";
import "./under-the-hood.css";

const SAMPLES = {
  ordinary: "ok see you at 5", // fixture n01
  scam: EXAMPLES.find((e) => e.id === "s03")!.text,
  family: EXAMPLES.find((e) => e.id === "s04")!.text,
};

const STEP_NAME = ["uth.step0", "uth.step1", "uth.step2"] as const satisfies readonly StringKey[];

function useCheckLog() {
  return useSyncExternalStore(subscribeCheckLog, getCheckLog, getCheckLog);
}

const FAILED_LABEL: Record<string, StringKey> = {
  quota: "uth.failQuota",
  busy: "uth.failBusy",
  privacy: "uth.failPrivacy",
  cloud: "uth.failed",
  offline: "uth.failOffline",
};

function fmtSize(n: number, lang: UiLang = "en") {
  return n < 1000 ? translate(lang, "uth.bytes", { n }) : translate(lang, "uth.kb", { n: (n / 1000).toFixed(1) });
}

/**
 * QA2W-P2-05: /check counts the masked message; the log counted the whole prompt. Show both, message first,
 * so the two pages agree on the number a judge compares.
 */
function SentCell({ e }: { e: CheckLogEntry }) {
  const { t, lang } = useI18n();
  const total = sentBytes(e);
  if (total === 0) return <>{t("uth.nothingSent")}</>;
  const msg = e.maskedPayload ? utf8Bytes(e.maskedPayload) : null;
  if (msg === null) return <>{t("uth.sizeMasked", { size: fmtSize(total, lang) })}</>;
  return (
    <>
      {t("uth.msgMasked", { size: fmtSize(msg, lang) })}
      <span className="sent-total">{t("uth.promptAll", { size: fmtSize(total, lang) })}</span>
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
  const { t, tx, L } = useI18n();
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
    const where = t(top.source === "on-device" ? "uth.whereDevice" : top.source === "cloud" ? "uth.whereCloud" : "uth.whereRules");
    setAnnounce(
      t(top.kind === "second-opinion" ? "uth.announceOpinion" : "uth.announceCheck", {
        verdict: L.verdictStamp(shownVerdict(top.verdict, isScreenshotEntry(top))),
        where,
        t: L.formatLatency(top.latencyMs),
      }),
    );
  }, [log, t, L]);

  return (
    <div className="page uth">
      <PageHeader title={t("nav.uth")}>{t("uth.sub")}</PageHeader>
      <p className="vh" role="status" aria-live="polite">
        {announce}
      </p>

      {!online && (
        <p className="uth-banner" role="status">
          {t("uth.offline")}
        </p>
      )}

      <div className="uth-cards">
        <ModelCard />
        <AppCheckCard />
        <section className="uth-card" aria-labelledby="c-session">
          <h2 id="c-session">{t("uth.browser")}</h2>
          <p className="big-num">
            {checks.length} <span>{checks.length === 1 ? t("uth.check1") : t("uth.checkN")}</span>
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
            {tx("uth.split", { d: <b>{counts.device}</b>, c: <b>{counts.cloud}</b>, r: <b>{counts.rules}</b> })}
          </p>
          <p className="split-key">
            {tx(cloudRequests === 1 ? "uth.requests1" : "uth.requestsN", { n: <b>{cloudRequests}</b> })}
            {opinions > 0 ? tx(opinions === 1 ? "uth.opinions1" : "uth.opinionsN", { n: <b>{opinions}</b> }) : null}
          </p>
        </section>
        {/* Full-width row: seven keys would make this card twice as tall as the others (QA5). */}
        <ConfigCard />
      </div>

      <HowItWorks />

      <Samples />

      <section className="uth-log" aria-labelledby="log-title">
        <div className="uth-log-head">
          <h2 id="log-title">{t("uth.logTitle")}</h2>
          {log.length > 0 && <ClearLog />}
        </div>
        {!persisted && (
          <p className="uth-note">{t("uth.logNoSave")}</p>
        )}
        {log.length === 0 ? (
          <p className="uth-empty">{tx("uth.logEmpty", { link: <Link to="/check">{t("uth.logEmptyLink")}</Link> })}</p>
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
  const { t, tx } = useI18n();
  return (
    <section className="uth-card" aria-labelledby="c-model">
      <h2 id="c-model">{t("uth.modelTitle")}</h2>
      {m.status === "checking" && <p>{t("uth.checking")}</p>}
      {m.status === "available" && (
        <>
          <SourceTag source="on-device" label={t("uth.ready")} />
          <p>{t("uth.readyBody")}</p>
        </>
      )}
      {m.status === "downloading" && (
        <>
          <p className="dl-pct">{pct === null ? t("uth.downloading") : t("uth.downloadingPct", { pct })}</p>
          <div className="uth-prog" role="progressbar" aria-label={t("model.progressLabel")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}>
            <i style={{ width: `${pct ?? 30}%` }} className={pct === null ? "indet" : undefined} />
          </div>
          <p>{settings.cloudWhileDownloading ? t("uth.untilCloud") : t("uth.untilQuick")}</p>
        </>
      )}
      {m.status === "downloadable" && (
        <>
          <p>{t("uth.notDownloaded")}</p>
          <Button size="sm" variant="ghost" icon={<DownloadIcon />} onClick={() => void m.startDownload()}>
            {t("uth.download")}
          </Button>
          {m.error && <p className="uth-note">{t(m.error as StringKey)}</p>}
        </>
      )}
      {m.status === "unavailable" && (
        <>
          <p>{t("uth.notAvailable")}</p>
          <p className="uth-detail">
            {t("uth.promptApi", { found: promptApi ? t("uth.found") : t("uth.notFound") })}
            {chrome ? <bdi dir="ltr">{` Chrome ${chrome}.`}</bdi> : ""}
          </p>
        </>
      )}
      <p className="uth-detail">{tx("uth.checkedWith", { code: <code dir="ltr">LanguageModel.availability()</code> })}</p>
    </section>
  );
}

function AppCheckCard() {
  const config = useConfig();
  const { t, tx } = useI18n();
  const label = t(appCheckMode === "recaptcha-enterprise" ? "uth.acRecaptcha" : appCheckMode === "debug" ? "uth.acDebug" : "uth.acOff");
  const detail = t(
    appCheckMode === "recaptcha-enterprise" ? "uth.acRecaptchaBody" : appCheckMode === "debug" ? "uth.acDebugBody" : "uth.acOffBody",
  );
  return (
    <section className="uth-card" aria-labelledby="c-appcheck">
      <h2 id="c-appcheck">App Check</h2>
      <p className="kv-strong">{label}</p>
      <p>{detail}</p>
      {/* When both Remote Config names are the same model, the fallback sentence would mean nothing (QA3-P2-13). */}
      {config.cloudModelFast === config.cloudModelDeep ? (
        <p className="uth-detail">{tx("uth.modelsSame", { m: <code dir="ltr">{config.cloudModelFast}</code> })}</p>
      ) : (
        <p className="uth-detail">
          {tx("uth.modelsTwo", { a: <code dir="ltr">{config.cloudModelFast}</code>, b: <code dir="ltr">{config.cloudModelDeep}</code> })}
        </p>
      )}
    </section>
  );
}

function relTime(ms: number, now: number, lang: UiLang): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 45) return translate(lang, "uth.justNow");
  const m = Math.round(s / 60);
  if (m < 60) return m === 1 ? translate(lang, "uth.min1") : translate(lang, "uth.minN", { n: m });
  const h = Math.round(m / 60);
  if (h < 24) return h === 1 ? translate(lang, "uth.hour1") : translate(lang, "uth.hourN", { n: h });
  return new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** Status line copy (remote-config.md §2). */
function rcStatusLine(rc: RemoteSnapshot, now: number, lang: UiLang): string {
  const when = rc.fetchedAt ? relTime(rc.fetchedAt, now, lang) : null;
  switch (rc.status) {
    case "fetching":
      return translate(lang, "uth.rcFetching");
    case "success":
      return when ? translate(lang, "uth.rcLast", { when }) : translate(lang, "uth.rcDefaults");
    case "failure":
      return when ? translate(lang, "uth.rcFailWhen", { when }) : translate(lang, "uth.rcFailDefaults");
    case "throttle":
      return translate(lang, "uth.rcThrottle");
    default:
      return translate(lang, "uth.rcDefaults");
  }
}

function ConfigCard() {
  const rc = useRemoteConfig();
  const { t, lang } = useI18n();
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
    ["scam_wave_enabled", String(v.scamWave.enabled)],
    ["scam_wave_min_reports", String(v.scamWave.minReports)],
    ["scam_wave_category", v.scamWave.category || "auto"],
  ];
  return (
    <section className="uth-card rc-card" aria-labelledby="c-rc">
      <h2 id="c-rc">Remote Config</h2>
      <p className="rc-status" role="status">
        {rcStatusLine(rc, now, lang)}
      </p>
      <dl className="rc-list">
        {rows.map(([k, val]) => (
          <div key={k} dir="ltr">
            <dt>
              <code>{k}</code>
            </dt>
            <dd>
              <code>{val}</code>
              <span className="rc-src" dir="auto">
                {rc.sources[k] === "remote" ? t("uth.rcRemote") : t("uth.rcDefault")}
              </span>
            </dd>
          </div>
        ))}
      </dl>
      {v.promptVersion !== rc.activePromptVersion && (
        <p className="uth-detail">{t("uth.rcPrompt", { want: v.promptVersion, have: rc.activePromptVersion })}</p>
      )}
      <div className="rc-foot">
        <p className="uth-detail">{rc.realtime ? t("uth.rcRealtime") : t("uth.rcNext")}</p>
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
          {t("uth.rcRefresh")}
        </Button>
      </div>
    </section>
  );
}

/** Code and API names: always left to right. */
const C = ({ children }: { children: string }) => <code dir="ltr">{children}</code>;

function HowItWorks() {
  const { t, tx } = useI18n();
  return (
    <section className="uth-how" aria-labelledby="how-title">
      <h2 id="how-title">{t("uth.howTitle")}</h2>
      <ol className="uth-stages">
        <li>
          <span className="n" aria-hidden="true">
            1
          </span>
          <div>
            <h3>{t("uth.how1Title")}</h3>
            <p>{tx("uth.how1Body", { fn: <C>analyzeHeuristics()</C>, src: <C>{'source: "rules"'}</C> })}</p>
          </div>
        </li>
        <li>
          <span className="n" aria-hidden="true">
            2
          </span>
          <div>
            <h3>{t("uth.how2Title")}</h3>
            <p>
              {tx("uth.how2Body1", {
                avail: <C>LanguageModel.availability()</C>,
                available: <C>available</C>,
                mode: <C>InferenceMode.ONLY_ON_DEVICE</C>,
                src: <C>inferenceSource</C>,
              })}
            </p>
            <p>
              {tx("uth.how2Body2", {
                mode: <C>InferenceMode.PREFER_ON_DEVICE</C>,
                src: <C>response.inferenceSource</C>,
                rc: <C>responseConstraint</C>,
                rjs: <C>responseJsonSchema</C>,
              })}
            </p>
            <div className="uth-tags">
              <SourceTag source="on-device" label={t("uth.how2Tag1")} />
              <SourceTag source="cloud" label={t("uth.how2Tag2")} />
            </div>
          </div>
        </li>
        <li>
          <span className="n" aria-hidden="true">
            3
          </span>
          <div>
            <h3>{t("uth.how3Title")}</h3>
            <p>{tx("uth.how3Body", { th: <C>escalation_threshold</C>, mode: <C>InferenceMode.ONLY_IN_CLOUD</C> })}</p>
            <div className="uth-tags">
              <SourceTag source="cloud" label={t("uth.how3Tag")} />
            </div>
          </div>
        </li>
      </ol>
      <p className="uth-detail">{t("uth.howFoot")}</p>
    </section>
  );
}

function Samples() {
  const [running, setRunning] = useState<null | string>(null);
  const [done, setDone] = useState(false);
  // QA2W-P2-08: without Gemini Nano (and with "ask me first" on) the scam sample stops at the quick look.
  // Offer the masked cloud verdict as an explicit, separate click, like /check does.
  const [canSend, setCanSend] = useState(false);
  const { t } = useI18n();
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
      <h2 id="samples-title">{t("uth.samplesTitle")}</h2>
      <p>{t("uth.samplesBody")}</p>
      <div className="uth-sample-row">
        <Button variant="ghost" size="sm" disabled={!!running} onClick={() => void run("ordinary")}>
          {t("uth.runOrdinary")}
        </Button>
        <Button variant="ghost" size="sm" disabled={!!running} onClick={() => void run("scam")}>
          {t("uth.runScam")}
        </Button>
        {canSend && (
          <Button size="sm" disabled={!!running} onClick={() => void run("scam", true)} icon={<CloudIcon />}>
            {t("uth.runSend")}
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
          {t("uth.runFamily")}
        </Button>
        {running && (
          <span className="uth-running" role="status">
            {t("uth.running")}
          </span>
        )}
        {done && !running && <Link to="/check">{t("uth.openInCheck")}</Link>}
      </div>
      {/* Kept out of the button label so the button fits a phone screen (QA3-P1-05). */}
      <p className="uth-sample-hint" id="sample-family-hint">
        {t("uth.familyHint")}
      </p>
    </section>
  );
}

function ClearLog() {
  const [confirming, setConfirming] = useState(false);
  const [cleared, setCleared] = useState(false);
  const { t } = useI18n();
  if (cleared) return <span role="status">{t("uth.cleared")}</span>;
  if (!confirming)
    return (
      <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
        {t("uth.clear")}
      </Button>
    );
  return (
    <span className="uth-confirm">
      {t("uth.clearConfirm")}
      <Button size="sm" onClick={() => (clearCheckLog(), setCleared(true))}>
        {t("uth.clear")}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
        {t("uth.keep")}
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
  const { t, L } = useI18n();
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(iv);
  }, []);
  return (
    <table className="uth-table">
      <thead>
        <tr>
          <th scope="col">{t("uth.colTime")}</th>
          <th scope="col">{t("uth.colMessage")}</th>
          <th scope="col">{t("uth.colStep")}</th>
          <th scope="col">{t("uth.colWhere")}</th>
          <th scope="col" className="col-mode">
            {t("uth.colMode")}
          </th>
          <th scope="col">{t("uth.colTaken")}</th>
          <th scope="col" className="col-sent">
            {t("uth.colSent")}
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
                <td data-label={t("uth.colTime")}>
                  <button type="button" className="row-toggle" aria-expanded={isOpen} aria-controls={`d-${e.id}`} onClick={() => setOpen(isOpen ? null : e.id)}>
                    <ChevronIcon className={isOpen ? "rot" : undefined} />
                    <span>{timeOf(e.at)}</span>
                    <span className="vh">{t("uth.details")}</span>
                  </button>
                  {now - e.at < 5000 && <span className="new-badge">{t("uth.new")}</span>}
                </td>
                <td className="col-msg" data-label={t("uth.colMessage")}>
                  {e.preview ? <MaskedText text={e.preview} /> : <span className="muted">{t("uth.notRecorded")}</span>}
                </td>
                <td data-label={t("uth.colStep")}>
                  <span className="step-cell">
                    {e.failed ? (
                      <span className="failed-pill">{t(FAILED_LABEL[e.failed] ?? "uth.failed")}</span>
                    ) : (
                      <Stamp variant={variantFor(shownVerdict(e.verdict, isScreenshotEntry(e)))} size="sm" />
                    )}
                    {t(STEP_NAME[e.stage])}
                  </span>
                </td>
                <td data-label={t("uth.colWhere")}>
                  <SourceTag source={e.source} label={e.source === "rules" ? t("result.quickStamp") : undefined} />
                </td>
                <td className="col-mode" data-label={t("uth.colMode")}>
                  {modes.length ? modes.map((m) => <code key={m} dir="ltr">{m}</code>) : <span className="muted">{t("uth.noModel")}</span>}
                </td>
                <td data-label={t("uth.colTaken")}>{L.formatLatency(e.latencyMs)}</td>
                <td className="col-sent" data-label={t("uth.colSent")}>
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

const REASON_TEXT: Record<string, StringKey> = {
  ordinary: "uth.rOrdinary",
  on_device_unavailable: "uth.rUnavailable",
  cloud_not_allowed: "uth.rNotAllowed",
  model_error: "uth.rModelError",
};

function EntryDetail({ e, entries }: { e: CheckLogEntry; entries: readonly CheckLogEntry[] }) {
  const { t, lang } = useI18n();
  const opinion = e.kind === "check" ? entries.find((x) => x.parentId === e.id) : undefined;
  const threshold = e.threshold ?? 0.6;
  const reasonKey = REASON_TEXT[e.reason ?? ""];
  const steps: Array<{ reached: boolean; text: string }> = [
    { reached: true, text: t("uth.signals", { n: (e.signals ?? []).length }) },
    e.kind === "second-opinion" || e.stage >= 1
      ? { reached: true, text: t(e.kind === "second-opinion" ? "uth.seeCheckRow" : e.source === "on-device" ? "uth.onLaptop" : "uth.inCloud") }
      : { reached: false, text: reasonKey ? t(reasonKey) : (e.note ?? t("uth.skipped")) },
    e.kind === "second-opinion"
      ? { reached: true, text: t("uth.inCloud") }
      : opinion
        ? { reached: true, text: t("uth.seeOpinionRow") }
        : {
            reached: false,
            text:
              e.stage === 0
                ? t("uth.notReached")
                : e.verdict === "safe"
                  ? t("uth.notNeededSafe")
                  : t("uth.notNeededSure", { p: Math.round(e.confidence * 100) }),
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
              {i + 1} {t(STEP_NAME[i])}
            </b>
            <span>{s.text}</span>
          </li>
        ))}
      </ol>

      {e.signals && e.signals.length > 0 && (
        <div className="chips" aria-label={t("uth.signalsAria")} dir="ltr">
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
              <code dir="ltr">{c.adapter ?? "call"}</code> &middot; <code dir="ltr">{c.mode}</code> &middot; {c.inferenceSource ?? t("uth.unknown")} &middot;{" "}
              <bdi dir="ltr">{c.ms} ms</bdi> &middot; {c.bytesSent ? t("uth.callSent", { size: fmtSize(c.bytesSent, lang) }) : t("uth.callNothing")}
              {c.model ? (
                <>
                  {" "}
                  &middot; <code>{c.model}</code>
                </>
              ) : null}
              {!c.ok && (
                <span className="failed">
                  {" "}
                  &middot; {t("uth.failed")}
                  {c.error ? `: ${c.error}` : ""}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {esc && (
        <p className="esc">
          {esc.reason === "user_asked"
            ? t("uth.escUser")
            : esc.reason === "language"
              ? t("uth.escLang")
              : t("uth.escConf", { c: Math.round((esc.confidence ?? 0) * 100), th: Math.round(esc.threshold * 100) })}
        </p>
      )}

      {sent ? (
        <div className="box cloud">
          <div className="cap">
            <CloudIcon />
            {e.failed ? t("uth.sentNoAnswer") : t("uth.sentMasked")}
          </div>
          <MaskedText text={sent} />
          {prompts.length > 0 && (
            <details className="prompt-details">
              <summary>{t("uth.showPrompt")}</summary>
              {prompts.map((c, i) => (
                <pre key={i} dir="ltr">
                  {c.prompt}
                </pre>
              ))}
            </details>
          )}
        </div>
      ) : (
        <div className="box local">
          <div className="cap">
            <LaptopIcon />
            {t("explain.stayed")}
          </div>
          {t("uth.nothingLeft")}
        </div>
      )}

      <p className="meta">
        {t("uth.meta", {
          pv: e.promptVersion ?? PROMPT_VERSION,
          th: threshold,
          av: e.availability ?? t("uth.unknown"),
          model: e.calls.find((c) => c.model)?.model ?? (e.source === "on-device" ? "Gemini Nano" : e.source === "rules" ? t("uth.modelNone") : t("uth.modelCloud")),
        })}
      </p>
      {e.learned && (
        <p className="meta" data-testid="uth-learned">
          {t("uth.learned", { score: e.learned.score.toFixed(2), state: e.learned.used ? t("uth.learnedUsed") : t("uth.learnedInfo") })}
        </p>
      )}
    </div>
  );
}
