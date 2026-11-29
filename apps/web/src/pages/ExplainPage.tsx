// /check/explain: masked cloud second opinion, side by side with what stayed on the laptop.
// Spec: docs/features/second-opinion.md. Design: docs/design/03-explain.html.
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Link } from "react-router";
import { maskText, residualNameRisk, type SecondOpinion, type UiLang, type Verdict } from "@scamshield/core";
import { translate } from "../i18n/translate";
import { Button } from "../components/Button";
import { ArrowDownIcon, BackIcon, CloudIcon, InboxIcon, LaptopIcon } from "../components/Icons";
import { MaskedText, PiiText } from "../components/MaskedText";
import { ResidualNames } from "../components/ConfirmCloudDialog";
import { PageHeader } from "../components/PageHeader";
import { ReportSheet } from "../components/ReportSheet";
import { ReadAloud } from "../components/ReadAloud";
import { Stamp, variantFor } from "../components/Stamp";
import { EmptyState, ErrorState, Skeleton } from "../components/States";
import { useCheckSession, useElapsed, useOnline } from "../hooks/useCheckSession";
import { startOpinion, type CheckSession } from "../lib/checkSession";
import { useConfig } from "../lib/config";
import { markHistoryReported } from "../lib/reports";
import { formatSwapFooter, localFlagReason, reportStepsFor } from "../lib/verdictLabels";
import { useI18n, type StringKey } from "../i18n";
import { curly } from "../components/VerdictSlip";
import { messageTextProps } from "../lib/textDirection";
import "./explain.css";

// Neutral headings: "Before you send anything" was wrong for an "account blocked" scam, where nothing is sent (QA3-P2-04).
const STEPS_HEADING: Record<Verdict, StringKey> = {
  scam: "explain.stepsNow",
  suspicious: "explain.stepsNow",
  safe: "explain.stepsSafe",
};

function BackLink() {
  const { t } = useI18n();
  return (
    <Link to="/check" className="back-link">
      <BackIcon width={16} height={16} />
      {t("explain.back")}
    </Link>
  );
}

export default function ExplainPage() {
  const session = useCheckSession();
  const { t } = useI18n();

  if (!session || (session.phase !== "checking" && !session.output)) {
    return (
      <div className="page">
        <PageHeader title={t("explain.title")} />
        <EmptyState
          icon={<InboxIcon />}
          title={t("explain.emptyTitle")}
          actions={
            <Button to="/check" size="sm">
              {t("nav.check")}
            </Button>
          }
        >
          <p>{t("explain.emptyBody")}</p>
        </EmptyState>
      </div>
    );
  }
  if (session.phase === "checking" || !session.output) {
    return (
      <div className="page">
        <PageHeader title={t("explain.title")} eyebrow={<BackLink />} />
        <EmptyState icon={<InboxIcon />} title={t("explain.stillTitle")} actions={<Button to="/check" size="sm">{t("explain.back")}</Button>}>
          <p>{t("explain.stillBody")}</p>
        </EmptyState>
      </div>
    );
  }
  return <Explain session={session} />;
}

function Explain({ session }: { session: CheckSession }) {
  const online = useOnline();
  const { t, lang } = useI18n();
  const out = session.output!;
  // Same deterministic masking core uses inside secondOpinion(); the cloud box switches to the
  // exact maskedPayload once the answer is back.
  // Words the user hides before confirming (shown in the left boxes straight away).
  const [hideDraft, setHideDraft] = useState<string[]>(session.hidden ?? []);
  const names = useMemo(() => [...out.names, ...(session.hidden ?? []), ...hideDraft], [out.names, session.hidden, hideDraft]);
  const preview = useMemo(() => maskText(session.text, names), [session.text, names]);
  const residual = useMemo(
    () => residualNameRisk(maskText(session.text, [...out.names, ...(session.hidden ?? [])]).masked),
    [session.text, out.names, session.hidden],
  );
  const toggleHide = (w: string) =>
    setHideDraft((h) => (h.some((x) => x.toLowerCase() === w.toLowerCase()) ? h.filter((x) => x.toLowerCase() !== w.toLowerCase()) : [...h, w]));
  const op = session.opinion;
  const payload = op?.maskedPayload ?? preview.masked;
  if (import.meta.env.DEV && op && op.maskedPayload !== preview.masked) console.warn("Second opinion payload differs from the preview");
  const nothingMasked = Object.keys(preview.counts).length === 0;
  // No names or numbers, but the link's path was cut to its website name (QA3-P2-03).
  const linkOnly = nothingMasked && payload.trim() !== session.text.trim();
  const refused = session.opinionError === "privacy";
  const sentOut = !!op || session.opinionState === "loading" || (session.opinionState === "error" && session.opinionError !== "needs_confirmation" && session.opinionError !== "privacy" && session.opinionError !== "offline" && session.opinionError !== "disabled");

  // Start the call when the page opens (unless the user must confirm, or the cloud is off / offline).
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || session.opinionState !== "idle") return;
    if (session.context.askBeforeCloud || !session.context.cloudEnabled || !navigator.onLine) return;
    asked.current = true;
    void startOpinion();
  }, [session.opinionState, session.context.askBeforeCloud, session.context.cloudEnabled]);

  return (
    <div className="page explain-page">
      <div className="explain-grid">
        <div className="explain-head">
          <div className="page-eyebrow">
            <BackLink />
          </div>
          {/* Past tense only once something has actually gone out (QA2W-P2-03). */}
          <h1>{sentOut ? t("explain.h1Sent") : t("explain.h1Would")}</h1>
          <p className="sub">{sentOut ? t("explain.subSent") : t("explain.subWould")}</p>
        </div>

        <section className="explain-boxes" aria-label={t("explain.boxesAria")}>
          <div className="box local" role="region" aria-label={t("explain.stayed")}>
            <div className="cap">
              <LaptopIcon />
              {t("explain.stayed")}
            </div>
            <div {...messageTextProps(session.text)}>
              <PiiText text={session.text} values={Object.values(preview.map)} />
            </div>
          </div>
          <div className="arrow">
            <ArrowDownIcon />
            {linkOnly ? t("explain.linkOnly") : nothingMasked ? t("explain.nothingToHide") : t("explain.maskedBefore")}
          </div>
          {refused ? (
            <div className="box nothing" role="region" aria-label={t("explain.sentAria")}>
              <div className="cap">
                <CloudIcon />
                {t("explain.nothingSent")}
              </div>
              {t("explain.stoppedBefore")}
            </div>
          ) : (
            <div className="box cloud" role="region" aria-label={t("explain.sentAria")}>
              <div className="cap">
                <CloudIcon />
                {op ? t("explain.sent") : t("confirm.wouldBeSent")}
              </div>
              <div {...messageTextProps(session.text)}>
                <MaskedText text={payload} />
              </div>
            </div>
          )}
          {!nothingMasked && (
            <div className="legend">
              <span>
                <span className="pii">{t("explain.legendYellow")}</span> {t("explain.legendYellowText")}
              </span>
              <span>
                <span className="mask">{t("explain.legendBlue")}</span> {t("explain.legendBlueText")}
              </span>
            </div>
          )}
        </section>

        {/* One short announcement per state (QA6-P1-03). The answer itself is not a live region: focus moves to its heading. */}
        <p className="vh" role="status">
          {opinionAnnouncement(session, online, lang)}
        </p>
        <aside className="answer" aria-busy={session.opinionState === "loading"}>
          <AnswerCard
            session={session}
            online={online}
            counts={preview.counts}
            linkOnly={linkOnly}
            residual={residual}
            hidden={hideDraft}
            onToggleHide={toggleHide}
          />
        </aside>
      </div>
    </div>
  );
}

/** What the page's status line says (QA6-P1-03): once when the call starts, once when the answer is ready. */
function opinionAnnouncement(session: CheckSession, online: boolean, lang: UiLang): string {
  const loading = session.opinionState === "loading" || (session.opinionState === "idle" && !session.context.askBeforeCloud && online);
  if (loading) return translate(lang, "explain.announceLoading");
  if (session.opinionState === "ready") return translate(lang, "explain.announceReady");
  return ""; // errors are announced by their own alert; the ask step is static text
}

function AnswerCard({
  session,
  online,
  counts,
  linkOnly,
  residual,
  hidden,
  onToggleHide,
}: {
  session: CheckSession;
  online: boolean;
  counts: Record<string, number | undefined>;
  linkOnly: boolean;
  residual: readonly string[];
  hidden: string[];
  onToggleHide: (w: string) => void;
}) {
  const first = session.output!.result;
  const { t, tx, L, lang } = useI18n();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const wasLoading = useRef(session.opinionState === "loading");
  // Idle + no confirmation needed: the page is starting the call right now, so show loading (no flash).
  const state =
    session.opinionState === "idle" && !session.context.askBeforeCloud && online ? "loading" : session.opinionState;
  const elapsed = useElapsed(session.opinionStartedAt, state === "loading");
  const [sharing, setSharing] = useState(false);
  const config = useConfig();
  // Report with the second opinion's category (more specific) and the language found on the laptop.
  const opCategory = session.opinion?.category;
  const reportResult = useMemo(
    () => ({ category: opCategory ?? first.category, language: first.language }),
    [opCategory, first.category, first.language],
  );

  useEffect(() => {
    if (session.opinionState === "loading") wasLoading.current = true;
    if (session.opinionState === "ready" && wasLoading.current) {
      wasLoading.current = false;
      headingRef.current?.focus();
    }
  }, [session.opinionState]);

  const back = (
    <Button to="/check" variant="ghost" size="sm">
      {t("explain.back")}
    </Button>
  );

  // Cloud switched off (Remote Config): no call. Show what the on-device check found.
  if (!session.context.cloudEnabled || session.opinionError === "disabled") {
    return (
      <div className="answer-state">
        <h2>{t("explain.offTitle")}</h2>
        <p>{first.source === "on-device" ? t("explain.offBodyDevice") : t("explain.offBodyFirst")}</p>
        {first.redFlags.length > 0 ? (
          <ol className="steps">
            {first.redFlags.map((f) => (
              <li key={f.quote}>{localFlagReason(f.reason, lang)}</li>
            ))}
          </ol>
        ) : (
          <p dir="auto">{first.advice}</p>
        )}
        <div className="report">{back}</div>
      </div>
    );
  }

  // Ask-before-cloud: explicit confirmation on this page too.
  if (state === "idle" || session.opinionError === "needs_confirmation") {
    if (!online) return <Offline firstOnDevice={first.source === "on-device"} />;
    return (
      <div className="answer-state">
        <span className="tag cloud">
          <CloudIcon />
          {t("explain.tag")}
        </span>
        <h2>{t("explain.askTitle")}</h2>
        <p>{tx("explain.askBody", { link: <Link to="/privacy">{t("check.askFirstLink")}</Link> })}</p>
        {residual.length > 0 && <ResidualNames words={residual} hidden={hidden} onToggle={onToggleHide} />}
        <div className="report">
          <Button icon={<CloudIcon />} size="sm" onClick={() => void startOpinion({ userConfirmed: true, extraNames: hidden })}>
            {t("confirm.send")}
          </Button>
          {back}
        </div>
      </div>
    );
  }

  if (state === "loading") {
    return (
      <div className="answer-loading">
        <div className="head">
          <span className="tag cloud">
            <CloudIcon />
            {t("explain.tag")}
          </span>
        </div>
        {/* Not a live region: the page's one status line says "Asking Gemini" once, and the seconds are hidden. */}
        <p className="loading-line">
          <span className="chip-prog indet" aria-hidden="true">
            <i />
          </span>
          <span>
            {t("explain.loading")}{" "}
            <b className="elapsed" aria-hidden="true">
              {t("pending.seconds", { s: elapsed })}
            </b>
          </span>
        </p>
        {elapsed >= 8 && <p className="loading-note">{t("explain.loadingNote")}</p>}
        <Skeleton width="80%" height={30} />
        <Skeleton width="55%" height={30} />
        <div className="loading-rows">
          <Skeleton width="100%" />
          <Skeleton width="94%" />
          <Skeleton width="70%" />
        </div>
        <Skeleton width="40%" height={18} />
        <div className="loading-rows">
          <Skeleton width="100%" height={22} />
          <Skeleton width="100%" height={22} />
          <Skeleton width="100%" height={22} />
        </div>
      </div>
    );
  }

  if (state === "error") {
    const e = session.opinionError;
    if (e === "offline" || !online) return <Offline firstOnDevice={first.source === "on-device"} />;
    if (e === "privacy") {
      return (
        <ErrorState tone="plain" title={t("explain.privacyTitle")} actions={back}>
          <p>{t("explain.privacyBody")}</p>
        </ErrorState>
      );
    }
    return (
      <ErrorState
        tone="plain"
        title={t("explain.errTitle")}
        onRetry={e === "quota" ? undefined : () => void startOpinion({ userConfirmed: true })}
        actions={back}
      >
        <p>
          {e === "quota" ? t("explain.errQuota") : e === "busy" ? t("explain.errBusy") : t("explain.errOther")}
        </p>
        {/* QA1-P0-04: never end on the error alone. The laptop's verdict and its next step still stand. */}
        {first.verdict !== "safe" && (
          <p className="still-stands">
            <b>{t("explain.stillStands", { verdict: L.verdictStamp(first.verdict) })}</b> {L.nextStepFor(first) ?? first.advice}
          </p>
        )}
      </ErrorState>
    );
  }

  const op = session.opinion!;
  const canShare = op.verdict !== "safe" && config.communityEnabled && !!session.output;
  return (
    <>
      <Answer
        op={op}
        names={[...(session.output?.names ?? []), ...(session.hidden ?? [])]}
        firstVerdict={first.verdict}
        counts={counts}
        linkOnly={linkOnly}
        headingRef={headingRef}
        onShare={canShare ? () => setSharing(true) : undefined}
      />
      {canShare && session.output && (
        <ReportSheet
          open={sharing}
          text={session.text}
          names={session.output.names}
          hidden={session.hidden}
          result={reportResult}
          onClose={() => setSharing(false)}
          onShared={() => void markHistoryReported(session.historyId)}
        />
      )}
    </>
  );
}

function Offline({ firstOnDevice }: { firstOnDevice: boolean }) {
  const online = useOnline();
  const { t } = useI18n();
  return (
    <ErrorState
      tone="plain"
      title={t("explain.offlineTitle")}
      onRetry={online ? () => void startOpinion({ userConfirmed: true }) : undefined}
      actions={
        !online ? (
          <Button size="sm" disabled aria-disabled="true">
            {t("state.tryAgain")}
          </Button>
        ) : undefined
      }
    >
      <p>{firstOnDevice ? t("explain.offlineBodyDevice") : t("explain.offlineBodyFirst")}</p>
    </ErrorState>
  );
}

/** "This is a "family emergency" scam." → curly double quotes. Text only. */
function smartQuotes(s: string): string {
  return s.replace(/"([^"]*)"/g, "\u201C$1\u201D");
}

function Answer({
  op,
  firstVerdict,
  counts,
  linkOnly,
  headingRef,
  onShare,
  names,
}: {
  op: SecondOpinion;
  /** Names known on this device (masked too if the only reading voice is online). */
  names?: readonly string[];
  firstVerdict: Verdict;
  counts: Record<string, number | undefined>;
  linkOnly: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  /** "Share with ScamShield" (report flow); absent on safe answers or when the community board is off. */
  onShare?: () => void;
}) {
  const { t, L, lang } = useI18n();
  const footer =
    formatSwapFooter(counts, lang) ?? (linkOnly ? t("explain.footerLinkOnly") : t("explain.footerNothing"));
  // Hand-written, generic rows by kind of scam; the model's reportTo list is ignored (QA4-P2-05).
  const reportRows = reportStepsFor(op.category, lang);
  const differs = op.verdict !== firstVerdict;
  return (
    <article className="answer-ready">
      <div className="head">
        <span className="tag cloud" title={t("explain.answeredIn", { t: L.formatLatencyIn(op.latencyMs) })}>
          <CloudIcon />
          {t("explain.tag")}
        </span>
        <Stamp variant={variantFor(op.verdict)} size="sm" />
      </div>
      <p className="answered">
        {t("explain.answeredIn", { t: L.formatLatencyIn(op.latencyMs) })} &middot; {L.categoryLabel(op.category)}
      </p>
      {differs && (
        <p className="differs">
          {t("explain.differs", {
            first: L.verdictStamp(firstVerdict),
            what: t(op.verdict === "scam" ? "explain.differsScam" : op.verdict === "suspicious" ? "explain.differsCheck" : "explain.differsSafe"),
          })}
        </p>
      )}
      {/* Gemini's own words: shown as returned, in their own direction (Phase 9.1). */}
      <h2 ref={headingRef} tabIndex={-1} dir="auto">
        {curly(smartQuotes(op.title))}
      </h2>
      {/* Gemini's words are read as shown; the frame (stamp, category, "What to do") is in the chosen language. */}
      <ReadAloud
        className="answer-read"
        names={names}
        build={() => ({
          verdict: op.verdict,
          confidence: op.confidence,
          category: op.category,
          nextStep: curly(smartQuotes(op.title)),
          detail: op.explanation ? curly(smartQuotes(op.explanation)) : undefined,
          steps: op.steps.map((x) => curly(x)),
        })}
      />
      {op.explanation && <p dir="auto">{curly(smartQuotes(op.explanation))}</p>}
      {op.steps.length > 0 && (
        <>
          <h3>{t(STEPS_HEADING[op.verdict])}</h3>
          <ol className="steps">
            {op.steps.map((s, i) => (
              <li key={i} dir="auto">
                {curly(s)}
              </li>
            ))}
          </ol>
        </>
      )}
      {op.verdict !== "safe" && (reportRows.length > 0 || onShare) && (
        <>
          <h3>{t("explain.reportIt")}</h3>
          {/* Our own generic wording, plain text, never links. */}
          {reportRows.length > 0 && (
            <ul className="report-rows">
              {reportRows.map((r, i) => (
                <li key={i}>{curly(r)}</li>
              ))}
            </ul>
          )}
          {onShare && (
            <div className="report">
              <Button variant="ghost" size="sm" onClick={onShare}>
                {t("explain.share")}
              </Button>
            </div>
          )}
        </>
      )}
      <div className="foot">{footer}</div>
    </article>
  );
}
