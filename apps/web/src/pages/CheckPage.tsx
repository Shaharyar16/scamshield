// /check: paste a message, get an instant quick check, then the Gemini Nano verdict (or a masked cloud check).
// Spec: docs/features/check-message.md. Design: docs/design/02-scan.html.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { maskText, residualNameRisk, warmupPrompt, warmupSchema, type CheckResult } from "@scamshield/core";
import { Button } from "../components/Button";
import { ConfirmCloudDialog } from "../components/ConfirmCloudDialog";
import { ReportSheet } from "../components/ReportSheet";
import { CloudIcon, ImageIcon, LaptopIcon, QuickIcon } from "../components/Icons";
import { MaskedText } from "../components/MaskedText";
import { MessageWithFlags } from "../components/MessageWithFlags";
import { SourceTag } from "../components/SourceTag";
import { Stamp, variantFor } from "../components/Stamp";
import { ErrorState, SkeletonSlip } from "../components/States";
import { VerdictSlip } from "../components/VerdictSlip";
import { useCheckSession, useElapsed, useOnline } from "../hooks/useCheckSession";
import { getModelStatus, useModelStatus } from "../hooks/useModelStatus";
import {
  deriveView,
  resetSession,
  setFeedback,
  showQuickCheck,
  startCheck,
  startOpinion,
  stopWaiting,
  type CheckSession,
} from "../lib/checkSession";
import { FALLBACK_COPY, canAskCloud, fallbackReason, notCheckedYet, rulesExtraSignals, type FallbackReason } from "../lib/checkOptions";
import { getConfig, useConfig } from "../lib/config";
import { EXAMPLES } from "../lib/examples";
import { dragHasFile, imageFromDataTransfer } from "../lib/image";
import { ScreenshotCheck } from "./check/ScreenshotCheck";
import { markHistoryReported } from "../lib/reports";
import { addFeedback, readSettings, removeLastFeedback } from "../lib/settings";
import { formatLatency, headlineFor, reportLabel, signalLabels, stampFor, utf8Bytes } from "../lib/verdictLabels";
import { messageTextProps } from "../lib/textDirection";
import "./check.css";

const MAX_CHARS = 4000;
const COUNTER_FROM = 3500;
const CLOUD_PAUSED = "Second opinions are paused right now. Your laptop’s verdict still stands.";
const EXPLAIN_HINT = "“Explain in detail” asks Gemini in the cloud. Numbers and the names we recognise are masked first.";
const OPINION_READY_HINT = "The second opinion came from Gemini in the cloud, masked.";
const ASK_CLOUD_LABEL = "Check with Gemini in the cloud (masked)";

/** "We check with you before using the cloud" + where to change it (QA2W-P1-02: the user never "asked"; it's the default). */
function AskFirstNote({ inResult = false }: { inResult?: boolean }) {
  return inResult ? (
    <>
      We check with you before using the cloud, so Gemini hasn&rsquo;t read this yet.{" "}
      <Link to="/privacy">Change this in Privacy</Link>.
    </>
  ) : (
    <>
      We check with you before using the cloud (<Link to="/privacy">change this in Privacy</Link>).
    </>
  );
}


let warmedUp = false;
/** Load Gemini Nano into memory before the first real check (cold start is ~35 s). Once per page load. */
function warmUp() {
  if (warmedUp || getModelStatus() !== "available") return;
  warmedUp = true;
  void import("../lib/firebase")
    .then(({ adapters }) => adapters.runOnDevice(warmupPrompt, warmupSchema))
    .catch(() => undefined);
}

export default function CheckPage() {
  const session = useCheckSession();
  const view = deriveView(session);
  const navigate = useNavigate();
  const online = useOnline();
  const model = useModelStatus();
  const [draft, setDraft] = useState(session && !(new URLSearchParams(location.search).get("report") === "1") ? session.text : "");
  const [confirm, setConfirm] = useState<null | "check" | "explain">(null);
  const [reporting, setReporting] = useState(false);
  const [params, setParams] = useSearchParams();
  const screenshotMode = params.get("mode") === "screenshot";
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const focusTextOnReturn = useRef(false);
  // /check?report=1 (from "Report a scam" on /community): open the preview after the NEXT check finishes.
  const reportArmedFor = useRef<number | null | undefined>(params.get("report") === "1" ? (session?.id ?? null) : undefined);
  // "Report a scam" lands on an empty box, not on whatever this tab checked last (QA2W-P2-10). The old check stays in history.
  useLayoutEffect(() => {
    if (params.get("report") === "1" && session && session.phase !== "checking") {
      reportArmedFor.current = null;
      resetSession();
    }
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const labelId = useId();
  const hintId = useId();

  // Stamp animation + focus only for results that arrive while this page is open (not on restore).
  const seenDone = useRef<number | null>(session && session.phase !== "checking" ? session.id : null);
  const seenPending = useRef<number | null>(session?.id ?? null);
  const asideRef = useRef<HTMLElement>(null);
  const [animateId, setAnimateId] = useState<number | null>(null);
  // QA6-P1-04: the button that started a check (an example, "Check this message", "Send the masked copy") unmounts,
  // so focus would fall to <body>. Move it to the result side's heading: the quick check's, the result's, or an
  // error's title. Never on restore.
  const focusResultSide = () =>
    requestAnimationFrame(() => {
      const h = headingRef.current ?? asideRef.current?.querySelector<HTMLElement>("h2");
      if (h) {
        if (!h.hasAttribute("tabindex")) h.tabIndex = -1;
        h.focus({ preventScroll: false });
      } else asideRef.current?.focus({ preventScroll: false });
    });
  const seenEarly = useRef<number | null>(session?.early ? session.id : null);
  useEffect(() => {
    if (!session) return;
    if (session.phase === "checking") {
      // Phase 8: Gemini Nano's verdict replaces the "still checking" slip: stamp it and move focus to its heading.
      if (session.early && seenEarly.current !== session.id) {
        seenEarly.current = session.id;
        seenPending.current = session.id;
        setAnimateId(session.id);
        focusResultSide();
        return;
      }
      if (seenPending.current === session.id) return;
      seenPending.current = session.id;
      focusResultSide();
      return;
    }
    if (seenDone.current === session.id) return;
    seenDone.current = session.id;
    seenPending.current = session.id;
    // The stamp already landed with the early verdict (same verdict): don't stamp it twice.
    if (seenEarly.current !== session.id) setAnimateId(session.id);
    focusResultSide();
  }, [session]);

  useEffect(() => {
    const armed = reportArmedFor.current;
    if (armed === undefined || !session || session.id === armed || session.phase === "checking" || !session.output) return;
    reportArmedFor.current = undefined;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("report");
        return next;
      },
      { replace: true },
    );
    if (session.output.result.verdict !== "safe" && getConfig().communityEnabled) setReporting(true);
  }, [session, setParams]);

  const editing = !session;
  const tooLong = draft.length > MAX_CHARS;
  const canSubmit = draft.trim().length > 0 && !tooLong;

  function submit(text = draft) {
    const t = text.trim();
    if (!t || t.length > MAX_CHARS) return;
    setDraft(t);
    void startCheck(t);
  }

  function checkAnother() {
    resetSession();
    setDraft("");
    // Back to the top, so the page title and top bar are in view again (QA3-P2-07).
    window.scrollTo({ top: 0 });
    requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
  }

  /** Switch to the screenshot check, optionally with a file dropped or pasted on the text view. */
  function openScreenshot(file: File | null = null) {
    setPendingFile(file);
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("mode", "screenshot");
      return next;
    });
  }

  /** "Type it instead": back to the text box, focused. */
  function typeInstead() {
    setPendingFile(null);
    focusTextOnReturn.current = true;
    if (session) resetSession();
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("mode");
      return next;
    });
  }

  useEffect(() => {
    if (screenshotMode || !focusTextOnReturn.current) return;
    focusTextOnReturn.current = false;
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, [screenshotMode]);

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submit();
    }
  }

  function explain(s: CheckSession) {
    if (s.opinionState === "ready" || s.opinionState === "loading") {
      navigate("/check/explain", { state: { checkId: s.id } });
      return;
    }
    if (s.context.askBeforeCloud && s.approvedMasked !== maskedPreview) {
      setConfirm("explain");
      return;
    }
    void startOpinion(s.context.askBeforeCloud ? { userConfirmed: true, extraNames: hideDraft } : {});
    navigate("/check/explain", { state: { checkId: s.id } });
  }

  // Words the user hides in the confirm dialog ("Hide it"). Reset for every new check.
  const [hideDraft, setHideDraft] = useState<string[]>([]);
  useEffect(() => setHideDraft(session?.hidden ?? []), [session?.id, session?.hidden]);
  const baseNames = useMemo(() => [...(session?.output?.names ?? []), ...(session?.hidden ?? [])], [session?.output?.names, session?.hidden]);
  const maskedPreview = useMemo(
    () => (session ? maskText(session.text, [...baseNames, ...hideDraft]).masked : ""),
    [session?.text, baseNames, hideDraft],
  );
  const residual = useMemo(() => (session ? residualNameRisk(maskText(session.text, baseNames).masked) : []), [session?.text, baseNames]);
  const toggleHide = (w: string) =>
    setHideDraft((h) => (h.some((x) => x.toLowerCase() === w.toLowerCase()) ? h.filter((x) => x.toLowerCase() !== w.toLowerCase()) : [...h, w]));

  if (screenshotMode) {
    return (
      <div className="page check-page">
        <ScreenshotCheck initialFile={pendingFile} onTypeInstead={typeInstead} />
      </div>
    );
  }

  return (
    <div
      className="page check-page"
      onDragOver={(e) => {
        if (!dragHasFile(e.dataTransfer)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDrop={(e) => {
        if (!dragHasFile(e.dataTransfer)) return;
        e.preventDefault();
        openScreenshot(imageFromDataTransfer(e.dataTransfer));
      }}
    >
      <h1 className="vh">Check a message</h1>
      <div className={`check-grid${editing ? "" : " has-result"}`}>
        <section className="check-main" aria-labelledby={labelId}>
          <div className="lbl">
            {editing ? (
              <label id={labelId} htmlFor="check-text">
                The message you got
              </label>
            ) : (
              <span id={labelId} className="lbl-name">
                The message you got
              </span>
            )}
            <span id={hintId}>{editing
                ? params.get("report") === "1"
                  ? "Paste it here. We check it first, then show you what would be shared."
                  : "Paste text or drop a screenshot"
                : "Checked message"}</span>
          </div>

          {editing ? (
            <textarea
              id="check-text"
              ref={textareaRef}
              {...messageTextProps(draft)}
              className="msg msg-edit"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              onFocus={warmUp}
              onPaste={(e) => {
                const f = imageFromDataTransfer(e.clipboardData);
                if (f && f.type.startsWith("image/")) {
                  e.preventDefault();
                  openScreenshot(f);
                }
              }}
              placeholder={"Paste the message here, for example: Your parcel is held at customs…"}
              aria-describedby={`${hintId} check-help`}
              spellCheck={false}
            />
          ) : (
            <MessageWithFlags text={session.text} redFlags={(view.kind === "result" || view.kind === "early") && view.result.verdict !== "safe" ? view.result.redFlags : []} />
          )}

          {editing && (
            <>
              {tooLong ? (
                <p className="too-long" role="alert" id="check-help">
                  That&rsquo;s a long message. We can check up to 4,000 characters. Paste the part that asks for money, codes
                  or a link.
                </p>
              ) : (
                <p className="counter" id="check-help" aria-live="polite">
                  {draft.length >= COUNTER_FROM
                    ? `${draft.length.toLocaleString("en-US")} of 4,000 characters`
                    : canSubmit
                      ? "Press Ctrl+Enter to check."
                      : ""}
                </p>
              )}
              <div className="row">
                <Button
                  onClick={() => submit()}
                  aria-disabled={!canSubmit}
                  disabled={tooLong}
                  title={!draft.trim() ? "Paste a message first" : undefined}
                >
                  Check this message
                </Button>
                {!draft.trim() && <span className="row-hint">Paste a message first</span>}
                <Button variant="ghost" size="sm" className="shot-btn" icon={<ImageIcon />} onClick={() => openScreenshot()}>
                  Check a screenshot
                </Button>
              </div>
              <div className="examples">
                <span className="examples-lbl">Try an example</span>
                <div className="examples-row">
                  {EXAMPLES.map((ex) => (
                    <Button
                      key={ex.id}
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setDraft(ex.text);
                        submit(ex.text);
                      }}
                    >
                      {ex.label}
                    </Button>
                  ))}
                </div>
              </div>
            </>
          )}

          {!editing && (
            <>
              <div className="row">
                {/* QA1-P2-25: a safe slip has its own "Check another message"; don't show two. */}
                {!(view.kind === "result" && view.result.verdict === "safe") && (
                  <Button variant="ghost" size="sm" onClick={checkAnother}>
                    Check another message
                  </Button>
                )}
                <Button variant="ghost" size="sm" icon={<ImageIcon />} onClick={() => openScreenshot()}>
                  Check a screenshot
                </Button>
                {view.kind === "result" && <WhereLine result={view.result} quickOnly={view.quickOnly} />}
              </div>
              {view.kind === "result" && <Provenance result={view.result} quickOnly={view.quickOnly} />}
            </>
          )}
        </section>

        <aside className="check-side" aria-label="Result" ref={asideRef} tabIndex={-1}>
          <LiveSummary view={view} />
          {view.kind === "empty" && <EmptySlip noNano={model.status === "unavailable"} />}
          {view.kind === "pending" && (
            <PendingSlip session={session!} quick={view.quick} stage={view.stage} modelReady={model.status === "available"} headingRef={headingRef} />
          )}
          {view.kind === "early" && session && (
            <EarlySlip session={session} result={view.result} animate={animateId === session.id} headingRef={headingRef} />
          )}
          {view.kind === "model-error" && (
            <ErrorState
              className="slip-error"
              title={view.failedStage === "cloud" ? "We couldn’t reach Gemini in the cloud" : "We couldn’t finish this check"}
              onRetry={() => submit(session!.text)}
              actions={
                <Button variant="ghost" size="sm" onClick={showQuickCheck}>
                  Show the quick check
                </Button>
              }
            >
              <p>
                {view.failedStage === "cloud"
                  ? "Only masked text was sent. Check your internet and try again."
                  : "Something went wrong on this laptop. Nothing was sent anywhere."}
              </p>
            </ErrorState>
          )}
          {view.kind === "privacy" && (
            <ErrorState
              className="slip-error"
              title="We stopped this check to protect your privacy"
              actions={
                <Button size="sm" onClick={showQuickCheck}>
                  Show the quick check
                </Button>
              }
            >
              <p>
                We couldn&rsquo;t hide every name and number in this message, so we didn&rsquo;t send it to the cloud. Nothing
                left your laptop.
              </p>
            </ErrorState>
          )}
          {view.kind === "error" && (
            <ErrorState className="slip-error" title="We couldn’t finish this check" onRetry={() => submit(session!.text)}>
              <p>Something went wrong on this laptop. Nothing was sent anywhere.</p>
            </ErrorState>
          )}
          {view.kind === "result" && session && (
            <ResultSlip
              session={session}
              result={view.result}
              quickOnly={view.quickOnly}
              online={online}
              animate={animateId === session.id && seenEarly.current !== session.id}
              headingRef={headingRef}
              maskedPreview={maskedPreview}
              onExplain={() => explain(session)}
              onAskCloud={() => setConfirm("check")}
              onCheckAnother={checkAnother}
              onReport={() => setReporting(true)}
            />
          )}
        </aside>
      </div>

      {session?.output && (
        <ReportSheet
          open={reporting}
          text={session.text}
          names={session.output.names}
          hidden={session.hidden}
          result={session.output.result}
          onClose={() => setReporting(false)}
          onShared={() => void markHistoryReported(session.historyId)}
        />
      )}

      {session && (
        <ConfirmCloudDialog
          open={confirm !== null}
          masked={maskedPreview}
          reason={session.context.askBeforeCloud ? <AskFirstNote /> : undefined}
          confirmLabel={confirm === "explain" ? "Send it and explain" : "Send the masked copy"}
          onCancel={() => setConfirm(null)}
          residual={residual}
          hidden={hideDraft}
          onToggleHide={toggleHide}
          onConfirm={() => {
            const what = confirm;
            setConfirm(null);
            if (what === "check") void startCheck(session.text, { userConfirmed: true, extraNames: hideDraft, approvedMasked: maskedPreview });
            else {
              void startOpinion({ userConfirmed: true, extraNames: hideDraft });
              navigate("/check/explain", { state: { checkId: session.id } });
            }
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

/**
 * The page's one status line (QA6-P1-03): one short announcement per stage, no ticking seconds.
 * - Quick check: its verdict and the number of signs, while the full check runs.
 * - Final result: the verdict only. Focus moves to the result heading, which reads the next step, so nothing is read
 *   twice.
 * - Errors: nothing here. Their box is an alert and its title gets focus.
 */
function LiveSummary({ view }: { view: ReturnType<typeof deriveView> }) {
  let text = "";
  if (view.kind === "pending") {
    const where = view.stage === "cloud-verdict" ? "Checking with Gemini in the cloud, masked." : "Still checking on this laptop.";
    const q = view.quick;
    if (!q) text = "Checking the message.";
    else {
      const n = signalLabels(q.signals).length;
      const signs = n === 0 ? "No obvious warning signs" : n === 1 ? "1 warning sign" : `${n} warning signs`;
      const verdict = q.verdict === "safe" ? "nothing obvious" : stampFor(q.verdict, q.confidence).big;
      text = `Quick check: ${verdict}. ${signs}. ${where}`;
    }
  } else if (view.kind === "early") {
    const st = stampFor(view.result.verdict, view.result.confidence);
    text = `Gemini Nano on this laptop: ${st.big}. Still writing the details.`;
  } else if (view.kind === "result") {
    const r = view.result;
    const st = stampFor(r.verdict, r.confidence);
    const quick = r.source === "rules" || view.quickOnly;
    if (notCheckedYet(r, view.quickOnly)) text = "Not checked yet. The quick check found no obvious warning signs.";
    else text = `Result: ${st.big}, ${quick ? "quick check" : st.small.toLowerCase()}.`;
  }
  return (
    <p className="vh" role="status" aria-live="polite">
      {text}
    </p>
  );
}

function EmptySlip({ noNano }: { noNano: boolean }) {
  const ask = readSettings().askBeforeCloud;
  return (
    <div className="slip slip-empty">
      <p className="slip-empty-title">Your result will appear here.</p>
      <ol className="mini-steps">
        <li>
          <span className="n" aria-hidden="true">
            1
          </span>
          <div>
            <b>A quick check</b>
            <span>Links, money and pressure words, spotted instantly.</span>
            <SourceTag source="rules" label="Quick check, no AI" />
          </div>
        </li>
        <li>
          <span className="n" aria-hidden="true">
            2
          </span>
          {noNano ? (
            // QA2W-P2-09: don't promise an on-device verdict on a browser that can't run Gemini Nano.
            <div>
              <b>A verdict from Gemini, masked</b>
              <span>
                This browser can&rsquo;t run Gemini Nano, so numbers and recognised names are masked first
                {ask ? ", and we check with you before anything is sent." : ", then Gemini in the cloud reads it."}
              </span>
              <SourceTag source="cloud" />
            </div>
          ) : (
            <div>
              <b>A verdict on this laptop</b>
              <span>Gemini Nano reads the whole message. Nothing is sent.</span>
              <SourceTag source="on-device" label="On this laptop" />
            </div>
          )}
        </li>
        <li>
          <span className="n" aria-hidden="true">
            3
          </span>
          <div>
            <b>{noNano ? "A second opinion, if you want one" : "The cloud, only if needed"}</b>
            <span>{noNano ? "Gemini explains what’s going on, still masked." : "Numbers and recognised names are masked first."}</span>
            <SourceTag source="cloud" />
          </div>
        </li>
      </ol>
    </div>
  );
}

const QUICK_TITLE = {
  scam: "This looks like a scam at first glance.",
  suspicious: "This has some warning signs.",
  safe: "Nothing obvious at first glance.",
} as const;

function PendingSlip({
  session,
  quick,
  stage,
  modelReady,
  headingRef,
}: {
  session: CheckSession;
  quick: CheckResult | null;
  stage: string | undefined;
  modelReady: boolean;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  const elapsed = useElapsed(session.startedAt, true);
  const cloud = stage === "cloud-verdict";
  const onDevice = stage === "on-device" || (!stage && modelReady);
  const line = cloud
    ? "Masking names and numbers, then checking with Gemini in the cloud…"
    : onDevice
      ? "Reading it on this laptop with Gemini Nano…"
      : "Getting the check ready…";
  const slowNote =
    onDevice && elapsed >= 12
      ? "The first check after Chrome starts can take about half a minute. Later checks are faster."
      : cloud && elapsed >= 10
        ? "Gemini in the cloud can take a little while to answer."
        : null;
  const status = (
    // Not a live region (QA6-P1-03): the page's LiveSummary announces each stage once, and the seconds are hidden.
    <div className="pending-box">
      <div className="pending-line">
        <span className="chip-prog indet" aria-hidden="true">
          <i />
        </span>
        <span>
          {line}{" "}
          <b className="elapsed" aria-hidden="true">
            {elapsed} s
          </b>
        </span>
      </div>
      {slowNote && <p className="pending-note">{slowNote}</p>}
      <div className="pending-foot">
        {cloud ? <SourceTag source="cloud" /> : onDevice ? <SourceTag source="on-device" label="On this laptop" /> : <span />}
        {quick && (
          <Button variant="text" size="sm" onClick={stopWaiting}>
            Stop waiting and keep the quick check
          </Button>
        )}
      </div>
    </div>
  );

  if (!quick) return <SkeletonSlip status={line} tag={<SourceTag source="on-device" label="On this laptop" />} />;
  const st = stampFor(quick.verdict, quick.confidence);
  const labels = signalLabels(quick.signals);
  return (
    <article className={`slip ${quick.verdict === "safe" ? "neutral" : st.tone} slip-quick`} aria-busy="true" aria-label="Quick check, still checking">
      <div className="quick-head">
        {/* No green stamp before a model has read it (QA2W-P1-01). */}
        {quick.verdict !== "safe" && <Stamp variant={variantFor(quick.verdict)} size="sm" />}
        <SourceTag source="rules" label="Quick check, no AI" />
      </div>
      <h2 ref={headingRef} tabIndex={-1}>
        {QUICK_TITLE[quick.verdict]}
      </h2>
      <p className="quick-sub">
        {cloud
          ? "This is a quick check for warning signs. Gemini in the cloud is reading the masked message now."
          : onDevice
            ? "This is a quick check for warning signs. Gemini Nano is reading the whole message now."
            : "This is a quick check for warning signs. The full check is starting."}
      </p>
      {labels.length > 0 && (
        <ul className="signals" aria-label="Warning signs spotted">
          {labels.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      )}
      {status}
    </article>
  );
}

/**
 * Phase 8: Gemini Nano's verdict is in; it is still writing its red flags and advice. Same stamp, heading and meter
 * as the final result (they can't change); the warning signs shown so far are the quick check's, and the slip says so.
 */
function EarlySlip({ session, result, animate, headingRef }: { session: CheckSession; result: CheckResult; animate: boolean; headingRef: Ref<HTMLHeadingElement> }) {
  const elapsed = useElapsed(session.startedAt, true);
  const safe = result.verdict === "safe";
  return (
    <VerdictSlip
      result={result}
      message={session.text}
      animateStamp={animate}
      headingRef={headingRef}
      className="slip-early"
      notice={
        <div className="notices">
          <div className="notice pending-details" aria-busy="true">
            <div className="pending-line">
              <span className="chip-prog indet" aria-hidden="true">
                <i />
              </span>
              <span>
                <b>Checked on this laptop in {formatLatency(result.latencyMs)}.</b>{" "}
                {safe
                  ? "Gemini Nano is still writing its reasons."
                  : result.redFlags.length
                    ? "Gemini Nano is still writing its warning signs and advice. The signs below are from the quick check until then."
                    : "Gemini Nano is still writing its warning signs and advice."}{" "}
                <b className="elapsed" aria-hidden="true">
                  {elapsed} s
                </b>
              </span>
            </div>
          </div>
        </div>
      }
    />
  );
}

function Notice({ tone = "neutral", title, children }: { tone?: "neutral" | "amber" | "cloud"; title?: string; children?: ReactNode }) {
  return (
    <div className={`notice ${tone}`}>
      {title && <b>{title}</b>}
      {children && <span>{children}</span>}
    </div>
  );
}

function ResultSlip({
  session,
  result,
  quickOnly,
  online,
  animate,
  headingRef,
  maskedPreview,
  onExplain,
  onAskCloud,
  onCheckAnother,
  onReport,
}: {
  session: CheckSession;
  result: CheckResult;
  quickOnly: boolean;
  online: boolean;
  animate: boolean;
  headingRef: Ref<HTMLHeadingElement>;
  maskedPreview: string;
  onExplain: () => void;
  onAskCloud: () => void;
  onCheckAnother: () => void;
  onReport: () => void;
}) {
  const ctx = { ...session.context, offline: session.context.offline || !online };
  const reason = quickOnly ? null : fallbackReason(result, session.context);
  const isRules = result.source === "rules";
  const ordinary = reason === "ordinary";
  // Rules' warning signs with a quote are numbered by <VerdictSlip>; the rest (no quote) are listed after, unnumbered.
  const labels = isRules && !ordinary && result.verdict !== "safe" ? rulesExtraSignals(result) : [];
  const config = useConfig();
  const opinionElapsed = useElapsed(session.opinionStartedAt, session.opinionState === "loading");

  const notices: ReactNode[] = [];
  if (quickOnly) {
    notices.push(
      <Notice key="q" tone="amber" title="This is the quick check only.">
        The full check didn&rsquo;t finish, so this is based on the warning signs we spotted.
      </Notice>,
    );
  } else if (reason && reason !== "ordinary" && reason !== "model_error") {
    notices.push(
      <Notice key="f" tone="amber" title="This was a quick check only.">
        <FallbackCopy reason={reason} />
      </Notice>,
    );
  } else if (result.source === "cloud") {
    notices.push(
      <Notice key="c" tone="cloud">
        {session.context.modelStatus === "downloading" || session.context.modelStatus === "downloadable"
          ? "Gemini Nano is still downloading, so this check used Gemini in the cloud. Numbers and the names we recognised were masked first."
          : "This browser can’t run Gemini Nano, so we checked in the cloud with numbers and recognised names masked."}
      </Notice>,
    );
  } else if (result.source === "on-device" && session.context.offline) {
    notices.push(<Notice key="o">You&rsquo;re offline. This check ran on your laptop.</Notice>);
  }
  // Signs with no quote: after the numbered list when there is one, else as the list itself (older core results).
  const extraList = labels.length ? (
    <ul key="s" className={`signals${result.redFlags.length ? " signals-after" : ""}`} aria-label={result.redFlags.length ? "Also spotted" : "Warning signs spotted"}>
      {labels.map((l) => (
        <li key={l}>{l}</li>
      ))}
    </ul>
  ) : null;
  if (extraList && !result.redFlags.length) notices.push(extraList);
  if (session.opinionState === "loading" && session.opinionAuto) {
    notices.push(
      <Notice key="op" tone="cloud" title="Getting a second opinion.">
        {result.language === "urdu" || result.language === "other"
          ? "Gemini Nano works best with English, so we’re also asking Gemini in the cloud, with numbers and recognised names masked."
          : "Gemini Nano wasn’t sure, so we’re also asking Gemini in the cloud, with numbers and recognised names masked."}{" "}
        <b className="elapsed">{opinionElapsed} s</b>
      </Notice>,
    );
  }

  const askCloud = !quickOnly && canAskCloud(reason, ctx);
  const cloudPaused = !session.context.cloudEnabled || !config.cloudEscalationEnabled;
  const showExplain = !askCloud && result.verdict !== "safe";
  const opinionReady = session.opinionState === "ready";

  const actions = (
    <>
      {askCloud && (
        <Button size="sm" icon={<CloudIcon />} onClick={onAskCloud}>
          {ASK_CLOUD_LABEL}
        </Button>
      )}
      {showExplain && (
        <Button
          size="sm"
          icon={<CloudIcon />}
          onClick={onExplain}
          disabled={(ctx.offline || cloudPaused) && !opinionReady}
        >
          {opinionReady ? "Read the second opinion" : "Explain in detail"}
        </Button>
      )}
      {result.verdict !== "safe" && config.communityEnabled && session.feedback?.kind !== "not_scam" && (
        <Button variant="ghost" size="sm" onClick={onReport}>
          {reportLabel(result.verdict)}
        </Button>
      )}
      {(result.verdict === "safe" || (!askCloud && !showExplain)) && (
        <Button variant="ghost" size="sm" onClick={onCheckAnother}>
          Check another message
        </Button>
      )}
      {!session.feedback && (
        <Button
          variant="text"
          size="sm"
          onClick={() => {
            const fb = { kind: result.verdict === "safe" ? ("is_scam" as const) : ("not_scam" as const), at: Date.now() };
            addFeedback({ ...fb, verdict: result.verdict, category: result.category, source: result.source });
            setFeedback(fb);
          }}
        >
          {result.verdict === "safe" ? "It’s a scam" : "It’s not a scam"}
        </Button>
      )}
    </>
  );

  const hint = askCloud ? (
    <details className="would-send">
      <summary>See what would be sent</summary>
      <div className="box cloud">
        <MaskedText text={maskedPreview} />
      </div>
    </details>
  ) : showExplain ? (
    opinionReady ? OPINION_READY_HINT : cloudPaused ? CLOUD_PAUSED : ctx.offline ? "Needs the internet." : EXPLAIN_HINT
  ) : undefined;

  const footer = session.feedback ? (
    <p className="feedback-line" role="status">
      Thanks for telling us. This note stays on your laptop.{" "}
      <button
        type="button"
        className="link-btn"
        onClick={() => {
          removeLastFeedback(session.feedback!.at);
          setFeedback(undefined);
        }}
      >
        Undo
      </button>
    </p>
  ) : undefined;

  if (notCheckedYet(result, quickOnly)) {
    return (
      <NotCheckedSlip
        result={result}
        reason={reason}
        askCloud={!quickOnly ? askCloud : canAskCloud("ask", ctx)}
        headingRef={headingRef}
        maskedPreview={maskedPreview}
        onAskCloud={onAskCloud}
        onCheckAnother={onCheckAnother}
      />
    );
  }

  return (
    <VerdictSlip
      result={result}
      message={session.text}
      animateStamp={animate}
      stampLabel={ordinary || quickOnly || isRules ? "Quick check" : undefined}
      headingRef={headingRef}
      notice={notices.length ? <div className="notices">{notices}</div> : undefined}
      afterFlags={extraList && result.redFlags.length ? extraList : undefined}
      actions={actions}
      hint={hint}
      footer={footer}
    />
  );
}

function FallbackCopy({ reason }: { reason: Exclude<FallbackReason, "ordinary" | "model_error"> }) {
  return reason === "ask" ? <AskFirstNote inResult /> : <>{FALLBACK_COPY[reason]}</>;
}

/**
 * QA2W-P1-01: the rules found nothing, but no model has read the message (ask-first, no Nano, offline, timeout).
 * That is not "Looks safe": no stamp, a plain "not checked yet", and the masked cloud check as the main button.
 * The green stamp stays for stage-0 "ordinary" chat only.
 */
function NotCheckedSlip({
  result,
  reason,
  askCloud,
  headingRef,
  maskedPreview,
  onAskCloud,
  onCheckAnother,
}: {
  result: CheckResult;
  reason: FallbackReason | null;
  askCloud: boolean;
  headingRef: Ref<HTMLHeadingElement>;
  maskedPreview: string;
  onAskCloud: () => void;
  onCheckAnother: () => void;
}) {
  const headingId = useId();
  const why = reason && reason !== "ordinary" && reason !== "model_error" ? reason : null;
  return (
    <article className="slip neutral slip-unchecked" aria-labelledby={headingId}>
      <span className="tag neutral unchecked-tag">Not checked yet</span>
      <h2 id={headingId} ref={headingRef} tabIndex={-1}>
        We haven&rsquo;t checked this with Gemini yet
      </h2>
      <p className="unchecked-lead">
        The quick check didn&rsquo;t spot the usual warning signs, but it doesn&rsquo;t read the message the way Gemini does.
      </p>
      {why && (
        <div className="notices">
          <Notice tone="amber">
            <FallbackCopy reason={why} />
          </Notice>
        </div>
      )}
      <div className="do">
        <h3>Until it&rsquo;s checked</h3>
        <p>Don&rsquo;t send money, codes or your details.</p>
      </div>
      <div className="acts">
        {askCloud && (
          <Button size="sm" icon={<CloudIcon />} onClick={onAskCloud}>
            {ASK_CLOUD_LABEL}
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={onCheckAnother}>
          Check another message
        </Button>
        {askCloud && (
          <div className="hint">
            <details className="would-send">
              <summary>See what would be sent</summary>
              <div className="box cloud">
                <MaskedText text={maskedPreview} />
              </div>
            </details>
          </div>
        )}
      </div>
      <div className="slip-meta">
        <span>Where this was checked</span>
        <SourceTag source="rules" latencyMs={result.latencyMs} />
      </div>
    </article>
  );
}

function WhereLine({ result, quickOnly }: { result: CheckResult; quickOnly: boolean }) {
  const s = formatLatency(result.latencyMs);
  if (result.source === "cloud")
    return (
      <span className="where">
        <CloudIcon stroke="#2F6DB5" />
        Checked in the cloud in {s}. Numbers and the names we recognised were masked first.
      </span>
    );
  if (result.source === "on-device" && !quickOnly)
    return (
      <span className="where">
        <LaptopIcon stroke="#1E7A4C" />
        Checked on this laptop in {s}. Nothing was sent.
      </span>
    );
  return (
    <span className="where">
      <QuickIcon />
      Checked instantly on this laptop. Nothing was sent.
    </span>
  );
}

function Provenance({ result, quickOnly }: { result: CheckResult; quickOnly: boolean }) {
  const isRules = result.source === "rules" || quickOnly;
  const count =
    result.verdict === "safe" ? 0 : isRules ? result.redFlags.length + rulesExtraSignals(result).length : result.redFlags.length;
  const sent = result.source === "cloud" && result.sentToCloud !== undefined ? result.sentToCloud : undefined;
  return (
    <div className="prov">
      <div>
        <b>{count}</b>
        <span>{count === 1 ? "warning sign found in the message" : "warning signs found in the message"}</span>
      </div>
      <div>
        {sent === undefined ? (
          <>
            <b>0 bytes</b>
            <span>sent to any server for this check</span>
          </>
        ) : (
          <>
            <b>{utf8Bytes(sent).toLocaleString("en-US")} bytes</b>
            <span>of masked text sent to Gemini</span>
            <details className="sent-details">
              <summary>See what was sent</summary>
              <div className="box cloud">
                <MaskedText text={sent} />
              </div>
            </details>
          </>
        )}
      </div>
      <div>
        <b>{isRules ? "Instant" : formatLatency(result.latencyMs)}</b>
        <span>{isRules ? "quick check, no AI" : result.source === "cloud" ? "to check, in the cloud" : "to check, on this laptop"}</span>
      </div>
      <p className="every-step">
        <Link to="/under-the-hood">See every step of this check</Link>
      </p>
    </div>
  );
}
