// /check: paste a message, get an instant quick check, then the Gemini Nano verdict (or a masked cloud check).
// Spec: docs/features/check-message.md. Design: docs/design/02-scan.html.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { maskText, residualNameRisk, warmupPrompt, warmupSchema, type CheckResult } from "@scamshield/core";
import { Button } from "../components/Button";
import { ConfirmCloudDialog } from "../components/ConfirmCloudDialog";
import { ReportSheet } from "../components/ReportSheet";
import { AskFamily } from "../components/AskFamily";
import { ScamWaveBanner } from "../components/ScamWaveBanner";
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
import { EXAMPLES, exampleLabelKey } from "../lib/examples";
import { dragHasFile, imageFromDataTransfer } from "../lib/image";
import { ScreenshotCheck } from "./check/ScreenshotCheck";
import { markHistoryReported } from "../lib/reports";
import { addFeedback, readSettings, removeLastFeedback } from "../lib/settings";
import { reportLabel, signalLabels, utf8Bytes } from "../lib/verdictLabels";
import { useI18n } from "../i18n";
import { messageTextProps } from "../lib/textDirection";
import "./check.css";

const MAX_CHARS = 4000;
const COUNTER_FROM = 3500;
/** "We check with you before using the cloud" + where to change it (QA2W-P1-02: the user never "asked"; it's the default). */
function AskFirstNote({ inResult = false }: { inResult?: boolean }) {
  const { t, tx } = useI18n();
  return inResult ? (
    <>{tx("check.askFirstResult", { link: <Link to="/privacy">{t("check.askFirstResultLink")}</Link> })}</>
  ) : (
    <>{tx("check.askFirst", { link: <Link to="/privacy">{t("check.askFirstLink")}</Link> })}</>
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
  const { t } = useI18n();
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
    const msg = text.trim();
    if (!msg || msg.length > MAX_CHARS) return;
    setDraft(msg);
    void startCheck(msg);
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
      <h1 className="vh">{t("check.h1")}</h1>
      <div className={`check-grid${editing ? "" : " has-result"}`}>
        <section className="check-main" aria-labelledby={labelId}>
          <div className="lbl">
            {editing ? (
              <label id={labelId} htmlFor="check-text">
                {t("check.label")}
              </label>
            ) : (
              <span id={labelId} className="lbl-name">
                {t("check.label")}
              </span>
            )}
            <span id={hintId}>{editing
                ? params.get("report") === "1"
                  ? t("check.hintReport")
                  : t("check.hintEdit")
                : t("check.hintDone")}</span>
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
              placeholder={t("check.placeholder")}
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
                  {t("check.tooLong")}
                </p>
              ) : (
                <p className="counter" id="check-help" aria-live="polite">
                  {draft.length >= COUNTER_FROM
                    ? t("check.counter", { n: draft.length.toLocaleString("en-US") })
                    : canSubmit
                      ? t("check.ctrlEnter")
                      : ""}
                </p>
              )}
              <div className="row">
                <Button
                  onClick={() => submit()}
                  aria-disabled={!canSubmit}
                  disabled={tooLong}
                  title={!draft.trim() ? t("check.pasteFirst") : undefined}
                >
                  {t("check.submit")}
                </Button>
                {!draft.trim() && <span className="row-hint">{t("check.pasteFirst")}</span>}
                <Button variant="ghost" size="sm" className="shot-btn" icon={<ImageIcon />} onClick={() => openScreenshot()}>
                  {t("check.screenshot")}
                </Button>
              </div>
              <div className="examples">
                <span className="examples-lbl">{t("check.tryExample")}</span>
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
                      {t(exampleLabelKey(ex.id))}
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
                    {t("check.another")}
                  </Button>
                )}
                <Button variant="ghost" size="sm" icon={<ImageIcon />} onClick={() => openScreenshot()}>
                  {t("check.screenshot")}
                </Button>
                {view.kind === "result" && <WhereLine result={view.result} quickOnly={view.quickOnly} />}
              </div>
              {view.kind === "result" && <Provenance result={view.result} quickOnly={view.quickOnly} />}
            </>
          )}
          {/* 9.4: below the check box, so it never pushes the box down when it arrives (QA9 P2). */}
          <ScamWaveBanner />
        </section>

        <aside className="check-side" aria-label={t("check.resultAria")} ref={asideRef} tabIndex={-1}>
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
              title={view.failedStage === "cloud" ? t("check.errCloudTitle") : t("check.errTitle")}
              onRetry={() => submit(session!.text)}
              actions={
                <Button variant="ghost" size="sm" onClick={showQuickCheck}>
                  {t("check.showQuick")}
                </Button>
              }
            >
              <p>{view.failedStage === "cloud" ? t("check.errCloudBody") : t("check.errBody")}</p>
            </ErrorState>
          )}
          {view.kind === "privacy" && (
            <ErrorState
              className="slip-error"
              title={t("check.privacyTitle")}
              actions={
                <Button size="sm" onClick={showQuickCheck}>
                  {t("check.showQuick")}
                </Button>
              }
            >
              <p>{t("check.privacyBody")}</p>
            </ErrorState>
          )}
          {view.kind === "error" && (
            <ErrorState className="slip-error" title={t("check.errTitle")} onRetry={() => submit(session!.text)}>
              <p>{t("check.errBody")}</p>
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
          confirmLabel={confirm === "explain" ? t("check.sendAndExplain") : t("confirm.send")}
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
  const { t, L, lang } = useI18n();
  let text = "";
  if (view.kind === "pending") {
    const where = view.stage === "cloud-verdict" ? t("live.cloudWhere") : t("live.deviceWhere");
    const q = view.quick;
    if (!q) text = t("live.checking");
    else {
      const n = signalLabels(q.signals).length;
      const signs = n === 0 ? t("live.signs0") : n === 1 ? t("live.signs1") : t("live.signsN", { n });
      const verdict = q.verdict === "safe" ? t("live.nothingObvious") : L.stampFor(q.verdict, q.confidence).big;
      text = t("live.quick", { verdict, signs, where });
    }
  } else if (view.kind === "early") {
    const st = L.stampFor(view.result.verdict, view.result.confidence);
    text = t("live.early", { verdict: st.big });
  } else if (view.kind === "result") {
    const r = view.result;
    const st = L.stampFor(r.verdict, r.confidence);
    const quick = r.source === "rules" || view.quickOnly;
    if (notCheckedYet(r, view.quickOnly)) text = t("live.notChecked");
    else text = t("live.result", { verdict: st.big, detail: quick ? t("live.quickDetail") : lang === "en" ? st.small.toLowerCase() : st.small });
  }
  return (
    <p className="vh" role="status" aria-live="polite">
      {text}
    </p>
  );
}

function EmptySlip({ noNano }: { noNano: boolean }) {
  const ask = readSettings().askBeforeCloud;
  const { t } = useI18n();
  return (
    <div className="slip slip-empty">
      <p className="slip-empty-title">{t("empty.title")}</p>
      <ol className="mini-steps">
        <li>
          <span className="n" aria-hidden="true">
            1
          </span>
          <div>
            <b>{t("empty.step1")}</b>
            <span>{t("empty.step1Body")}</span>
            <SourceTag source="rules" />
          </div>
        </li>
        <li>
          <span className="n" aria-hidden="true">
            2
          </span>
          {noNano ? (
            // QA2W-P2-09: don't promise an on-device verdict on a browser that can't run Gemini Nano.
            <div>
              <b>{t("empty.step2Cloud")}</b>
              <span>{ask ? t("empty.step2CloudAsk") : t("empty.step2CloudAuto")}</span>
              <SourceTag source="cloud" />
            </div>
          ) : (
            <div>
              <b>{t("empty.step2")}</b>
              <span>{t("empty.step2Body")}</span>
              <SourceTag source="on-device" label={t("source.onThisLaptop")} />
            </div>
          )}
        </li>
        <li>
          <span className="n" aria-hidden="true">
            3
          </span>
          <div>
            <b>{noNano ? t("empty.step3Cloud") : t("empty.step3")}</b>
            <span>{noNano ? t("empty.step3CloudBody") : t("empty.step3Body")}</span>
            <SourceTag source="cloud" />
          </div>
        </li>
      </ol>
    </div>
  );
}

const QUICK_TITLE = {
  scam: "quick.scam",
  suspicious: "quick.suspicious",
  safe: "quick.safe",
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
  const { t, L, lang } = useI18n();
  const cloud = stage === "cloud-verdict";
  const onDevice = stage === "on-device" || (!stage && modelReady);
  const line = cloud ? t("pending.cloud") : onDevice ? t("pending.device") : t("pending.starting");
  const slowNote =
    onDevice && elapsed >= 12 ? t("pending.slowDevice") : cloud && elapsed >= 10 ? t("pending.slowCloud") : null;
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
            {t("pending.seconds", { s: elapsed })}
          </b>
        </span>
      </div>
      {slowNote && <p className="pending-note">{slowNote}</p>}
      <div className="pending-foot">
        {cloud ? <SourceTag source="cloud" /> : onDevice ? <SourceTag source="on-device" label={t("source.onThisLaptop")} /> : <span />}
        {quick && (
          <Button variant="text" size="sm" onClick={stopWaiting}>
            {t("pending.stop")}
          </Button>
        )}
      </div>
    </div>
  );

  if (!quick) return <SkeletonSlip status={line} tag={<SourceTag source="on-device" label={t("source.onThisLaptop")} />} />;
  const st = L.stampFor(quick.verdict, quick.confidence);
  const labels = signalLabels(quick.signals, lang);
  return (
    <article className={`slip ${quick.verdict === "safe" ? "neutral" : st.tone} slip-quick`} aria-busy="true" aria-label={t("pending.aria")}>
      <div className="quick-head">
        {/* No green stamp before a model has read it (QA2W-P1-01). */}
        {quick.verdict !== "safe" && <Stamp variant={variantFor(quick.verdict)} size="sm" />}
        <SourceTag source="rules" />
      </div>
      <h2 ref={headingRef} tabIndex={-1}>
        {t(QUICK_TITLE[quick.verdict])}
      </h2>
      <p className="quick-sub">{cloud ? t("pending.subCloud") : onDevice ? t("pending.subDevice") : t("pending.subStarting")}</p>
      {labels.length > 0 && (
        <ul className="signals" aria-label={t("pending.signsAria")}>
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
  const { t, L } = useI18n();
  const safe = result.verdict === "safe";
  return (
    <VerdictSlip
      result={result}
      message={session.text}
      animateStamp={animate}
      headingRef={headingRef}
      className="slip-early"
      readAloud={false}
      notice={
        <div className="notices">
          <div className="notice pending-details" aria-busy="true">
            <div className="pending-line">
              <span className="chip-prog indet" aria-hidden="true">
                <i />
              </span>
              <span>
                <b>{t("early.checked", { t: L.formatLatencyIn(result.latencyMs) })}</b>{" "}
                {safe ? t("early.safe") : result.redFlags.length ? t("early.withQuick") : t("early.plain")}{" "}
                <b className="elapsed" aria-hidden="true">
                  {t("pending.seconds", { s: elapsed })}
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
  const { t, lang } = useI18n();
  const reason = quickOnly ? null : fallbackReason(result, session.context);
  const isRules = result.source === "rules";
  const ordinary = reason === "ordinary";
  // Rules' warning signs with a quote are numbered by <VerdictSlip>; the rest (no quote) are listed after, unnumbered.
  const labels = isRules && !ordinary && result.verdict !== "safe" ? rulesExtraSignals(result, lang) : [];
  const config = useConfig();
  const opinionElapsed = useElapsed(session.opinionStartedAt, session.opinionState === "loading");

  const notices: ReactNode[] = [];
  if (quickOnly) {
    notices.push(
      <Notice key="q" tone="amber" title={t("result.quickOnlyTitle")}>
        {t("result.quickOnlyBody")}
      </Notice>,
    );
  } else if (reason && reason !== "ordinary" && reason !== "model_error") {
    notices.push(
      <Notice key="f" tone="amber" title={t("result.fallbackTitle")}>
        <FallbackCopy reason={reason} />
      </Notice>,
    );
  } else if (result.source === "cloud") {
    notices.push(
      <Notice key="c" tone="cloud">
        {session.context.modelStatus === "downloading" || session.context.modelStatus === "downloadable"
          ? t("result.cloudDownloading")
          : t("result.cloudNoNano")}
      </Notice>,
    );
  } else if (result.source === "on-device" && session.context.offline) {
    notices.push(<Notice key="o">{t("result.offline")}</Notice>);
  }
  // Signs with no quote: after the numbered list when there is one, else as the list itself (older core results).
  const extraList = labels.length ? (
    <ul key="s" className={`signals${result.redFlags.length ? " signals-after" : ""}`} aria-label={result.redFlags.length ? t("result.alsoSpotted") : t("pending.signsAria")}>
      {labels.map((l) => (
        <li key={l}>{l}</li>
      ))}
    </ul>
  ) : null;
  if (extraList && !result.redFlags.length) notices.push(extraList);
  if (session.opinionState === "loading" && session.opinionAuto) {
    notices.push(
      <Notice key="op" tone="cloud" title={t("result.opinionTitle")}>
        {result.language === "urdu" || result.language === "other" ? t("result.opinionLanguage") : t("result.opinionUnsure")}{" "}
        <b className="elapsed">{t("pending.seconds", { s: opinionElapsed })}</b>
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
          {t("check.askCloud")}
        </Button>
      )}
      {showExplain && (
        <Button
          size="sm"
          icon={<CloudIcon />}
          onClick={onExplain}
          disabled={(ctx.offline || cloudPaused) && !opinionReady}
        >
          {opinionReady ? t("result.readOpinion") : t("result.explain")}
        </Button>
      )}
      {result.verdict !== "safe" && config.communityEnabled && session.feedback?.kind !== "not_scam" && (
        <Button variant="ghost" size="sm" onClick={onReport}>
          {reportLabel(result.verdict, lang)}
        </Button>
      )}
      {session.feedback?.kind !== "not_scam" && (
        <AskFamily message={session.text} result={result} names={session.output?.names ?? []} hidden={session.hidden ?? []} />
      )}
      {(result.verdict === "safe" || (!askCloud && !showExplain)) && (
        <Button variant="ghost" size="sm" onClick={onCheckAnother}>
          {t("check.another")}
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
          {result.verdict === "safe" ? t("result.isScam") : t("result.notScam")}
        </Button>
      )}
    </>
  );

  const hint = askCloud ? (
    <details className="would-send">
      <summary>{t("result.seeWouldSend")}</summary>
      <div className="box cloud">
        <MaskedText text={maskedPreview} />
      </div>
    </details>
  ) : showExplain ? (
    opinionReady ? t("check.opinionReadyHint") : cloudPaused ? t("check.cloudPaused") : ctx.offline ? t("result.needsInternet") : t("check.explainHint")
  ) : undefined;

  const footer = session.feedback ? (
    <p className="feedback-line" role="status">
      {t("result.thanks")}{" "}
      <button
        type="button"
        className="link-btn"
        onClick={() => {
          removeLastFeedback(session.feedback!.at);
          setFeedback(undefined);
        }}
      >
        {t("result.undo")}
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
      stampLabelKey={ordinary || quickOnly || isRules ? "result.quickStamp" : undefined}
      extraSigns={labels.length ? (l) => rulesExtraSignals(result, l) : undefined}
      names={[...(session.output?.names ?? []), ...(session.hidden ?? [])]}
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
  const { t } = useI18n();
  return reason === "ask" ? <AskFirstNote inResult /> : <>{t(FALLBACK_COPY[reason])}</>;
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
  const { t } = useI18n();
  const why = reason && reason !== "ordinary" && reason !== "model_error" ? reason : null;
  return (
    <article className="slip neutral slip-unchecked" aria-labelledby={headingId}>
      <span className="tag neutral unchecked-tag">{t("unchecked.tag")}</span>
      <h2 id={headingId} ref={headingRef} tabIndex={-1}>
        {t("unchecked.title")}
      </h2>
      <p className="unchecked-lead">{t("unchecked.lead")}</p>
      {why && (
        <div className="notices">
          <Notice tone="amber">
            <FallbackCopy reason={why} />
          </Notice>
        </div>
      )}
      <div className="do">
        <h3>{t("unchecked.untilTitle")}</h3>
        <p>{t("unchecked.untilBody")}</p>
      </div>
      <div className="acts">
        {askCloud && (
          <Button size="sm" icon={<CloudIcon />} onClick={onAskCloud}>
            {t("check.askCloud")}
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={onCheckAnother}>
          {t("check.another")}
        </Button>
        {askCloud && (
          <div className="hint">
            <details className="would-send">
              <summary>{t("result.seeWouldSend")}</summary>
              <div className="box cloud">
                <MaskedText text={maskedPreview} />
              </div>
            </details>
          </div>
        )}
      </div>
      <div className="slip-meta">
        <span>{t("slip.where")}</span>
        <SourceTag source="rules" latencyMs={result.latencyMs} />
      </div>
    </article>
  );
}

function WhereLine({ result, quickOnly }: { result: CheckResult; quickOnly: boolean }) {
  const { t, L } = useI18n();
  const s = L.formatLatencyIn(result.latencyMs);
  if (result.source === "cloud")
    return (
      <span className="where">
        <CloudIcon stroke="#2F6DB5" />
        {t("where.cloud", { t: s })}
      </span>
    );
  if (result.source === "on-device" && !quickOnly)
    return (
      <span className="where">
        <LaptopIcon stroke="#1E7A4C" />
        {t("where.device", { t: s })}
      </span>
    );
  return (
    <span className="where">
      <QuickIcon />
      {t("where.instant")}
    </span>
  );
}

function Provenance({ result, quickOnly }: { result: CheckResult; quickOnly: boolean }) {
  const isRules = result.source === "rules" || quickOnly;
  const { t, L } = useI18n();
  const count =
    result.verdict === "safe" ? 0 : isRules ? result.redFlags.length + rulesExtraSignals(result).length : result.redFlags.length;
  const sent = result.source === "cloud" && result.sentToCloud !== undefined ? result.sentToCloud : undefined;
  return (
    <div className="prov">
      <div>
        <b>{count}</b>
        <span>{count === 1 ? t("prov.sign1") : t("prov.signN")}</span>
      </div>
      <div>
        {sent === undefined ? (
          <>
            <b>{t("prov.zeroBytes")}</b>
            <span>{t("prov.zeroBytesSub")}</span>
          </>
        ) : (
          <>
            <b>{t("prov.bytes", { n: utf8Bytes(sent).toLocaleString("en-US") })}</b>
            <span>{t("prov.bytesSub")}</span>
            <details className="sent-details">
              <summary>{t("prov.seeSent")}</summary>
              <div className="box cloud">
                <MaskedText text={sent} />
              </div>
            </details>
          </>
        )}
      </div>
      <div>
        <b>{isRules ? t("prov.instant") : L.formatLatency(result.latencyMs)}</b>
        <span>{isRules ? t("prov.rulesSub") : result.source === "cloud" ? t("prov.cloudSub") : t("prov.deviceSub")}</span>
      </div>
      <p className="every-step">
        <Link to="/under-the-hood">{t("prov.everyStep")}</Link>
      </p>
    </div>
  );
}
