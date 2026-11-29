// /check/explain: masked cloud second opinion, side by side with what stayed on the laptop.
// Spec: docs/features/second-opinion.md. Design: docs/design/03-explain.html.
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Link } from "react-router";
import { maskText, residualNameRisk, type SecondOpinion, type Verdict } from "@scamshield/core";
import { Button } from "../components/Button";
import { ArrowDownIcon, BackIcon, CloudIcon, InboxIcon, LaptopIcon } from "../components/Icons";
import { MaskedText, PiiText } from "../components/MaskedText";
import { ResidualNames } from "../components/ConfirmCloudDialog";
import { PageHeader } from "../components/PageHeader";
import { ReportSheet } from "../components/ReportSheet";
import { Stamp, variantFor } from "../components/Stamp";
import { EmptyState, ErrorState, Skeleton } from "../components/States";
import { useCheckSession, useElapsed, useOnline } from "../hooks/useCheckSession";
import { startOpinion, type CheckSession } from "../lib/checkSession";
import { useConfig } from "../lib/config";
import { markHistoryReported } from "../lib/reports";
import { CATEGORY_LABEL, VERDICT_STAMP, formatLatency, formatSwapFooter, nextStepFor, reportStepsFor } from "../lib/verdictLabels";
import { curly } from "../components/VerdictSlip";
import { messageTextProps } from "../lib/textDirection";
import "./explain.css";

// Neutral headings: "Before you send anything" was wrong for an "account blocked" scam, where nothing is sent (QA3-P2-04).
const STEPS_HEADING: Record<Verdict, string> = {
  scam: "What to do now",
  suspicious: "What to do now",
  safe: "Good to know",
};


const BackLink = () => (
  <Link to="/check" className="back-link">
    <BackIcon width={16} height={16} />
    Back to the verdict
  </Link>
);

export default function ExplainPage() {
  const session = useCheckSession();

  if (!session || (session.phase !== "checking" && !session.output)) {
    return (
      <div className="page">
        <PageHeader title="Second opinion" />
        <EmptyState
          icon={<InboxIcon />}
          title="Nothing to explain yet"
          actions={
            <Button to="/check" size="sm">
              Check a message
            </Button>
          }
        >
          <p>Check a message first. Then you can ask Gemini for a second opinion.</p>
        </EmptyState>
      </div>
    );
  }
  if (session.phase === "checking" || !session.output) {
    return (
      <div className="page">
        <PageHeader title="Second opinion" eyebrow={<BackLink />} />
        <EmptyState icon={<InboxIcon />} title="Your message is still being checked" actions={<Button to="/check" size="sm">Back to the verdict</Button>}>
          <p>Go back to see the result. Then you can ask for a second opinion.</p>
        </EmptyState>
      </div>
    );
  }
  return <Explain session={session} />;
}

function Explain({ session }: { session: CheckSession }) {
  const online = useOnline();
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
          <h1>{sentOut ? "What we sent for a second opinion" : "What we’d send for a second opinion"}</h1>
          <p className="sub">
            {sentOut
              ? "Your laptop masked every number and the names it recognised before asking Gemini in the cloud."
              : "Your laptop masks every number and the names it recognises before anything goes to Gemini in the cloud."}
          </p>
        </div>

        <section className="explain-boxes" aria-label="What stayed and what was sent">
          <div className="box local" role="region" aria-label="Stayed on your laptop">
            <div className="cap">
              <LaptopIcon />
              Stayed on your laptop
            </div>
            <div {...messageTextProps(session.text)}>
              <PiiText text={session.text} values={Object.values(preview.map)} />
            </div>
          </div>
          <div className="arrow">
            <ArrowDownIcon />
            {linkOnly
              ? "Only the link was shortened to its website name"
              : nothingMasked
                ? "We found no names or numbers to hide"
                : "Masked on your laptop before sending"}
          </div>
          {refused ? (
            <div className="box nothing" role="region" aria-label="Sent to Gemini, masked">
              <div className="cap">
                <CloudIcon />
                Nothing was sent
              </div>
              We stopped before sending, because not every name and number could be hidden.
            </div>
          ) : (
            <div className="box cloud" role="region" aria-label="Sent to Gemini, masked">
              <div className="cap">
                <CloudIcon />
                {op ? "Sent to Gemini" : "Would be sent to Gemini"}
              </div>
              <div {...messageTextProps(session.text)}>
                <MaskedText text={payload} />
              </div>
            </div>
          )}
          {!nothingMasked && (
            <div className="legend">
              <span>
                <span className="pii">Yellow</span> never left your laptop
              </span>
              <span>
                <span className="mask">Blue</span> placeholder Gemini saw
              </span>
            </div>
          )}
        </section>

        {/* One short announcement per state (QA6-P1-03). The answer itself is not a live region: focus moves to its heading. */}
        <p className="vh" role="status">
          {opinionAnnouncement(session, online)}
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
function opinionAnnouncement(session: CheckSession, online: boolean): string {
  const loading = session.opinionState === "loading" || (session.opinionState === "idle" && !session.context.askBeforeCloud && online);
  if (loading) return "Asking Gemini in the cloud. It only sees the masked copy.";
  if (session.opinionState === "ready") return "Gemini’s answer is ready.";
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
      Back to the verdict
    </Button>
  );

  // Cloud switched off (Remote Config): no call. Show what the on-device check found.
  if (!session.context.cloudEnabled || session.opinionError === "disabled") {
    return (
      <div className="answer-state">
        <h2>Second opinions are switched off right now</h2>
        <p>
          {first.source === "on-device" ? "Your on-device result" : "Your first result"} still stands. Here&rsquo;s what it found:
        </p>
        {first.redFlags.length > 0 ? (
          <ol className="steps">
            {first.redFlags.map((f) => (
              <li key={f.quote}>{f.reason}</li>
            ))}
          </ol>
        ) : (
          <p>{first.advice}</p>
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
          Second opinion from Gemini
        </span>
        <h2>Send the masked copy to Gemini?</h2>
        <p>
          We check with you before using the cloud (<Link to="/privacy">change this in Privacy</Link>). Gemini will only see the
          blue, masked version: names and numbers stay on this laptop.
        </p>
        {residual.length > 0 && <ResidualNames words={residual} hidden={hidden} onToggle={onToggleHide} />}
        <div className="report">
          <Button icon={<CloudIcon />} size="sm" onClick={() => void startOpinion({ userConfirmed: true, extraNames: hidden })}>
            Send the masked copy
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
            Second opinion from Gemini
          </span>
        </div>
        {/* Not a live region: the page's one status line says "Asking Gemini" once, and the seconds are hidden. */}
        <p className="loading-line">
          <span className="chip-prog indet" aria-hidden="true">
            <i />
          </span>
          <span>
            Asking Gemini in the cloud. It only sees the blue placeholders.{" "}
            <b className="elapsed" aria-hidden="true">
              {elapsed} s
            </b>
          </span>
        </p>
        {elapsed >= 8 && <p className="loading-note">This can take a little while. Nothing else is sent while you wait.</p>}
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
        <ErrorState tone="plain" title="We stopped to protect your privacy" actions={back}>
          <p>We couldn&rsquo;t hide every name and number in this message, so nothing was sent.</p>
        </ErrorState>
      );
    }
    return (
      <ErrorState
        tone="plain"
        title="We couldn’t get a second opinion"
        onRetry={e === "quota" ? undefined : () => void startOpinion({ userConfirmed: true })}
        actions={back}
      >
        <p>
          {e === "quota"
            ? "Gemini in the cloud has hit its daily limit. The check on this laptop still works."
            : e === "busy"
            ? "Gemini in the cloud is busy right now. The check on this laptop still works. Please try again in a minute."
            : "Only the masked text in the blue box was sent. Please try again in a moment."}
        </p>
        {/* QA1-P0-04: never end on the error alone. The laptop's verdict and its next step still stand. */}
        {first.verdict !== "safe" && (
          <p className="still-stands">
            <b>Your laptop&rsquo;s verdict still stands: {VERDICT_STAMP[first.verdict]}.</b> {nextStepFor(first) ?? first.advice}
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
  return (
    <ErrorState
      tone="plain"
      title="You’re offline"
      onRetry={online ? () => void startOpinion({ userConfirmed: true }) : undefined}
      actions={
        !online ? (
          <Button size="sm" disabled aria-disabled="true">
            Try again
          </Button>
        ) : undefined
      }
    >
      <p>
        A second opinion needs the internet. Nothing was sent. {firstOnDevice ? "Your on-device result" : "Your first result"} still
        stands.
      </p>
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
}: {
  op: SecondOpinion;
  firstVerdict: Verdict;
  counts: Record<string, number | undefined>;
  linkOnly: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  /** "Share with ScamShield" (report flow); absent on safe answers or when the community board is off. */
  onShare?: () => void;
}) {
  const footer =
    formatSwapFooter(counts) ??
    (linkOnly
      ? "Only the link was shortened to its website name. The message had no names or numbers to hide."
      : "This message had no names or numbers, so it was sent as it is.");
  // Hand-written, generic rows by kind of scam; the model's reportTo list is ignored (QA4-P2-05).
  const reportRows = reportStepsFor(op.category);
  const differs = op.verdict !== firstVerdict;
  return (
    <article className="answer-ready">
      <div className="head">
        <span className="tag cloud" title={`Answered in ${formatLatency(op.latencyMs)}`}>
          <CloudIcon />
          Second opinion from Gemini
        </span>
        <Stamp variant={variantFor(op.verdict)} size="sm" />
      </div>
      <p className="answered">
        Answered in {formatLatency(op.latencyMs)} &middot; {CATEGORY_LABEL[op.category]}
      </p>
      {differs && (
        <p className="differs">
          On your laptop this was marked &ldquo;{VERDICT_STAMP[firstVerdict]}&rdquo;. Gemini in the cloud thinks{" "}
          {op.verdict === "scam" ? "this is a scam" : op.verdict === "suspicious" ? "you should check first" : "this looks safe"}.
        </p>
      )}
      <h2 ref={headingRef} tabIndex={-1}>
        {curly(smartQuotes(op.title))}
      </h2>
      {op.explanation && <p>{curly(smartQuotes(op.explanation))}</p>}
      {op.steps.length > 0 && (
        <>
          <h3>{STEPS_HEADING[op.verdict]}</h3>
          <ol className="steps">
            {op.steps.map((s, i) => (
              <li key={i}>{curly(s)}</li>
            ))}
          </ol>
        </>
      )}
      {op.verdict !== "safe" && (reportRows.length > 0 || onShare) && (
        <>
          <h3>Report it</h3>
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
                Share with ScamShield
              </Button>
            </div>
          )}
        </>
      )}
      <div className="foot">{footer}</div>
    </article>
  );
}
