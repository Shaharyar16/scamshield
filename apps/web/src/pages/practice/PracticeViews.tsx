import { forwardRef, useMemo, type ReactNode, type Ref } from "react";
import { isCorrect, practiceItemFor, type PracticeItem, type PracticeKind, type RoundSummary, type UiLang } from "@scamshield/core";
import { translate, useI18n, type StringKey } from "../../i18n";
import { localFlagReason } from "../../lib/verdictLabels";
import { Button } from "../../components/Button";
import { LaptopIcon } from "../../components/Icons";
import { MessageWithFlags } from "../../components/MessageWithFlags";
import { Skeleton } from "../../components/States";
import { Stamp } from "../../components/Stamp";
import { numberFlags } from "../../lib/flagSegments";
import type { ModelStatus } from "../../hooks/useModelStatus";

/** Copy keys (i18n/strings.ts). */
export const PRACTICE_COPY = {
  title: "nav.practice",
  sub: "pr.sub",
  body: "pr.body",
  generating: "pr.generating",
  wrongSafeExtra: "pr.wrongSafeExtra",
  error: "pr.error",
} as const satisfies Record<string, StringKey>;

/** Core's feedbackHeading, in the UI language (same rule: right, or which kind it really was). */
export function feedbackHeading(item: Pick<PracticeItem, "kind">, answer: PracticeKind, lang: UiLang): string {
  if (isCorrect(item, answer)) return translate(lang, "pr.right");
  return translate(lang, item.kind === "scam" ? "pr.wrongScam" : "pr.wrongSafe");
}

/** Core summarizeRound's words, in the UI language (same thresholds: 90% and 60%). */
export function summaryText(s: RoundSummary, lang: UiLang): { headline: string; sentence: string; encouragement: string } {
  if (lang === "en") return s;
  const ratio = s.total ? s.score / s.total : 0;
  const v = { score: s.score, total: s.total };
  return {
    headline: translate(lang, "pr.headline", v),
    sentence: translate(lang, "pr.sentence", v),
    encouragement: translate(lang, ratio >= 0.9 ? "pr.encHigh" : ratio >= 0.6 ? "pr.encMid" : "pr.encLow"),
  };
}

/** Where a practice message came from. Honest, every time. */
export function OriginTag({ origin }: { origin: PracticeItem["origin"] }) {
  const { t } = useI18n();
  return origin === "on-device" ? (
    <span className="tag local">
      <LaptopIcon />
      {t("pr.madeHere")}
    </span>
  ) : (
    <span className="tag neutral">{t("pr.fromSet")}</span>
  );
}

export function ModelLine({ status }: { status: ModelStatus | "checking" }) {
  const { t } = useI18n();
  if (status === "available")
    return (
      <p className="pr-model">
        <span className="tag local">
          <LaptopIcon />
          {t("model.available")}
        </span>
        <span>{t("pr.modelReady")}</span>
      </p>
    );
  if (status === "checking") return <p className="pr-model" aria-hidden="true">&nbsp;</p>;
  return <p className="pr-model">{status === "downloading" ? t("pr.modelDownloading") : t("pr.modelNone")}</p>;
}

export function Progress({ index, total, score }: { index: number; total: number; score: number }) {
  const { t } = useI18n();
  return (
    <div className="pr-progress">
      <div className="pr-progress-row">
        <span>{t("pr.progress", { i: index + 1, n: total })}</span>
        <span>{t("pr.score", { n: score })}</span>
      </div>
      <div
        className="pr-bar"
        role="progressbar"
        aria-label={t("pr.progressAria")}
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={index + 1}
        aria-valuetext={t("pr.progress", { i: index + 1, n: total })}
      >
        <i style={{ width: `${((index + 1) / total) * 100}%` }} />
      </div>
    </div>
  );
}

/** The practice message. Flags are underlined and numbered only after answering a scam. */
export function PracticeMessage({ item: original, reveal }: { item: PracticeItem; reveal: boolean }) {
  const { t, lang } = useI18n();
  // Practice-set messages have an Urdu copy (core practice.ur.ts); Gemini Nano's own messages stay as written.
  const item = useMemo(() => practiceItemFor(original, lang), [original, lang]);
  // First-strong isolate: "+92 311 0000482" keeps its order inside the Urdu "from" line.
  const sender = `⁨${item.sender}⁩`;
  return (
    <div className="pr-msg">
      <MessageWithFlags text={item.text} redFlags={reveal ? item.redFlags : []} from={t("pr.from", { sender })} />
      {/* After answering, the slip carries the origin tag; showing it twice was noise (QA1-P2-21). */}
      {!reveal && (
        <div className="pr-msg-foot">
          <OriginTag origin={item.origin} />
        </div>
      )}
    </div>
  );
}

export function MessageSkeleton() {
  return (
    <div className="pr-msg">
      <div className="msg pr-msg-skel" aria-hidden="true">
        <Skeleton width="38%" height={12} />
        <Skeleton width="96%" />
        <Skeleton width="90%" />
        <Skeleton width="70%" />
      </div>
    </div>
  );
}

export function QuestionPanel({ onAnswer }: { onAnswer: (a: PracticeKind) => void }) {
  const { t } = useI18n();
  return (
    <section className="pr-panel" aria-labelledby="pr-q">
      <h2 id="pr-q" tabIndex={-1}>
        {t("pr.q")}
      </h2>
      <p>{t("pr.qBody")}</p>
      <div className="pr-answers">
        <button type="button" className="pr-answer" onClick={() => onAnswer("scam")}>
          {t("pr.isScam")}
        </button>
        <button type="button" className="pr-answer" onClick={() => onAnswer("safe")}>
          {t("pr.looksSafe")}
        </button>
      </div>
    </section>
  );
}

export function WaitingPanel({ generating }: { generating: boolean }) {
  const { t } = useI18n();
  return (
    <section className="pr-panel" aria-busy="true">
      <h2>{t("pr.q")}</h2>
      <p role="status" aria-live="polite">
        {generating ? t(PRACTICE_COPY.generating) : t("pr.nextLoading")}
      </p>
      <div className="pr-answers" aria-hidden="true">
        <Skeleton shape="block" height={56} />
        <Skeleton shape="block" height={56} />
      </div>
    </section>
  );
}

export function liveFeedback(item: PracticeItem, answer: PracticeKind, lang: UiLang = "en"): string {
  const head = feedbackHeading(item, answer, lang);
  if (item.kind === "scam") {
    const n = item.redFlags.length;
    return translate(lang, n === 1 ? "pr.liveScam1" : "pr.liveScamN", { head, n });
  }
  return translate(lang, "pr.liveSafe", { head });
}

export interface FeedbackSlipProps {
  item: PracticeItem;
  answer: PracticeKind;
  action: ReactNode;
  animate?: boolean;
}

/** The answer, as a verdict slip (02-scan): stamp, right/wrong heading, numbered signs, one next step. */
export const FeedbackSlip = forwardRef<HTMLHeadingElement, FeedbackSlipProps>(function FeedbackSlip({ item: original, answer, action, animate }, ref) {
  const { t, L, lang } = useI18n();
  const item = useMemo(() => practiceItemFor(original, lang), [original, lang]);
  const scam = item.kind === "scam";
  const numbered = useMemo(() => numberFlags(item.text, item.redFlags), [item]);
  const right = isCorrect(item, answer);
  return (
    <section className={`slip pr-slip${scam ? "" : " green"}`} aria-labelledby={`pr-fb-${item.id}`}>
      <div className="slip-top">
        <Stamp variant={scam ? "scam" : "safe"} animate={animate} />
        <OriginTag origin={item.origin} />
      </div>
      <h2 id={`pr-fb-${item.id}`} ref={ref} tabIndex={-1} className={right ? "right" : "wrong"}>
        {feedbackHeading(item, answer, lang)}
      </h2>
      <p className="kind">{L.categoryLabel(scam ? item.category : "none")}</p>
      {!scam && !right && <p className="pr-extra">{t(PRACTICE_COPY.wrongSafeExtra)}</p>}
      {scam ? (
        <>
          <h3 className="pr-list-h">{t("pr.signs")}</h3>
          <ol className="flags pr-flags">
            {numbered.map((f) => (
              <li key={f.n}>
                <b aria-hidden="true">{f.n}</b>
                <span>
                  <span className="vh">{t("slip.warningSignN", { n: f.n })}</span>
                  <span dir="auto">{localFlagReason(f.flag.reason, lang)}</span>
                </span>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <>
          <h3 className="pr-list-h">{t("pr.whyFine")}</h3>
          <ul className="pr-why">
            {item.whySafe.map((s, i) => (
              <li key={i} dir="auto">
                {s}
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="do">
        <h3>{scam ? t("slip.whatToDo") : t("pr.goodHabit")}</h3>
        <p dir="auto">{item.tip}</p>
      </div>
      <div className="acts">{action}</div>
    </section>
  );
});

export function SummaryView({
  summary,
  best,
  onReview,
  onAgain,
  headingRef,
}: {
  summary: RoundSummary;
  best: number | null;
  onReview: (i: number) => void;
  onAgain: () => void;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  const { t, L, lang } = useI18n();
  const words = summaryText(summary, lang);
  return (
    <section className="pr-summary" aria-labelledby="pr-sum">
      <h2 id="pr-sum" ref={headingRef} tabIndex={-1} className="pr-score">
        {words.headline}
      </h2>
      <p className="pr-sentence">{words.sentence}</p>
      <p className="pr-enc">{words.encouragement}</p>
      {best !== null && <p className="pr-best">{t("pr.best", { n: best })}</p>}
      {summary.misses.length > 0 && (
        <div className="pr-misses">
          <h3>{t("pr.missesTitle")}</h3>
          <ul>
            {summary.misses.map((miss, i) => {
              const m = practiceItemFor(miss, lang);
              return (
                <li key={m.id}>
                  <button type="button" onClick={() => onReview(i)}>
                    <b>{L.categoryLabel(m.kind === "scam" ? m.category : "none")}</b>
                    <span dir="auto">
                      {m.text.length > 60 ? `${m.text.slice(0, 60).trimEnd()}…` : m.text}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <div className="acts">
        <Button onClick={onAgain}>{t("pr.again")}</Button>
        <Button variant="ghost" to="/check">
          {t("pr.checkReal")}
        </Button>
      </div>
    </section>
  );
}

export const IntroSteps = () => {
  const { t } = useI18n();
  return (
  <ol className="pr-steps">
    <li>
      <span className="n" aria-hidden="true">
        1
      </span>
      <div>
        <b>{t("pr.step1")}</b>
        <span>{t("pr.step1Body")}</span>
      </div>
    </li>
    <li>
      <span className="n" aria-hidden="true">
        2
      </span>
      <div>
        <b>{t("pr.step2")}</b>
        <span>{t("pr.step2Body")}</span>
      </div>
    </li>
    <li>
      <span className="n" aria-hidden="true">
        3
      </span>
      <div>
        <b>{t("pr.step3")}</b>
        <span>{t("pr.step3Body")}</span>
      </div>
    </li>
  </ol>
  );
};
