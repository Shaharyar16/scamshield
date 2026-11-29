import { forwardRef, useMemo, type ReactNode, type Ref } from "react";
import { CATEGORY_LABEL, feedbackHeading, isCorrect, type PracticeItem, type PracticeKind, type RoundSummary } from "@scamshield/core";
import { Button } from "../../components/Button";
import { LaptopIcon } from "../../components/Icons";
import { MessageWithFlags } from "../../components/MessageWithFlags";
import { Skeleton } from "../../components/States";
import { Stamp } from "../../components/Stamp";
import { numberFlags } from "../../lib/flagSegments";
import type { ModelStatus } from "../../hooks/useModelStatus";

export const PRACTICE_COPY = {
  title: "Spot the scam",
  sub: "Read each message and decide if it’s a scam. Nothing you do here leaves this laptop.",
  body: "We’ll show you 10 messages. Some are scams, some are normal. There’s no timer, so take your time.",
  generating: "Writing a practice message on this laptop…",
  wrongSafeExtra: "Being careful is never wrong. If you’re unsure about a real message, check it on ScamShield.",
  error: "Something went wrong loading the practice. Reload the page to try again.",
} as const;

/** Where a practice message came from. Honest, every time. */
export function OriginTag({ origin }: { origin: PracticeItem["origin"] }) {
  return origin === "on-device" ? (
    <span className="tag local">
      <LaptopIcon />
      Made on this laptop
    </span>
  ) : (
    <span className="tag neutral">From the practice set</span>
  );
}

export function ModelLine({ status }: { status: ModelStatus | "checking" }) {
  if (status === "available")
    return (
      <p className="pr-model">
        <span className="tag local">
          <LaptopIcon />
          Gemini Nano ready
        </span>
        <span>New practice messages are written on this laptop.</span>
      </p>
    );
  if (status === "checking") return <p className="pr-model" aria-hidden="true">&nbsp;</p>;
  return (
    <p className="pr-model">
      {status === "downloading"
        ? "Gemini Nano is still downloading. Until it’s ready, we’ll use our practice set. It works the same way."
        : "Gemini Nano isn’t available on this laptop, so we’ll use our practice set. It works the same way."}
    </p>
  );
}

export function Progress({ index, total, score }: { index: number; total: number; score: number }) {
  return (
    <div className="pr-progress">
      <div className="pr-progress-row">
        <span>
          Message {index + 1} of {total}
        </span>
        <span>Score: {score}</span>
      </div>
      <div
        className="pr-bar"
        role="progressbar"
        aria-label="Progress"
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={index + 1}
        aria-valuetext={`Message ${index + 1} of ${total}`}
      >
        <i style={{ width: `${((index + 1) / total) * 100}%` }} />
      </div>
    </div>
  );
}

/** The practice message. Flags are underlined and numbered only after answering a scam. */
export function PracticeMessage({ item, reveal }: { item: PracticeItem; reveal: boolean }) {
  return (
    <div className="pr-msg">
      <MessageWithFlags text={item.text} redFlags={reveal ? item.redFlags : []} from={`From ${item.sender}`} />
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
  return (
    <section className="pr-panel" aria-labelledby="pr-q">
      <h2 id="pr-q" tabIndex={-1}>
        Is this a scam?
      </h2>
      <p>Read the message carefully. There’s no timer.</p>
      <div className="pr-answers">
        <button type="button" className="pr-answer" onClick={() => onAnswer("scam")}>
          It’s a scam
        </button>
        <button type="button" className="pr-answer" onClick={() => onAnswer("safe")}>
          It looks safe
        </button>
      </div>
    </section>
  );
}

export function WaitingPanel({ generating }: { generating: boolean }) {
  return (
    <section className="pr-panel" aria-busy="true">
      <h2>Is this a scam?</h2>
      <p role="status" aria-live="polite">
        {generating ? PRACTICE_COPY.generating : "Getting the next message…"}
      </p>
      <div className="pr-answers" aria-hidden="true">
        <Skeleton shape="block" height={56} />
        <Skeleton shape="block" height={56} />
      </div>
    </section>
  );
}

export function liveFeedback(item: PracticeItem, answer: PracticeKind): string {
  const head = feedbackHeading(item, answer);
  if (item.kind === "scam") {
    const n = item.redFlags.length;
    return `${head} This was a scam. ${n === 1 ? "1 warning sign" : `${n} warning signs`}.`;
  }
  return `${head} This was a normal message.`;
}

export interface FeedbackSlipProps {
  item: PracticeItem;
  answer: PracticeKind;
  action: ReactNode;
  animate?: boolean;
}

/** The answer, as a verdict slip (02-scan): stamp, right/wrong heading, numbered signs, one next step. */
export const FeedbackSlip = forwardRef<HTMLHeadingElement, FeedbackSlipProps>(function FeedbackSlip({ item, answer, action, animate }, ref) {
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
        {feedbackHeading(item, answer)}
      </h2>
      <p className="kind">{scam ? CATEGORY_LABEL[item.category] : "Ordinary message"}</p>
      {!scam && !right && <p className="pr-extra">{PRACTICE_COPY.wrongSafeExtra}</p>}
      {scam ? (
        <>
          <h3 className="pr-list-h">The warning signs</h3>
          <ol className="flags pr-flags">
            {numbered.map((f) => (
              <li key={f.n}>
                <b aria-hidden="true">{f.n}</b>
                <span>
                  <span className="vh">Warning sign {f.n}: </span>
                  {f.flag.reason}
                </span>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <>
          <h3 className="pr-list-h">Why it’s fine</h3>
          <ul className="pr-why">
            {item.whySafe.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        </>
      )}
      <div className="do">
        <h3>{scam ? "What to do" : "Good habit"}</h3>
        <p>{item.tip}</p>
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
  return (
    <section className="pr-summary" aria-labelledby="pr-sum">
      <h2 id="pr-sum" ref={headingRef} tabIndex={-1} className="pr-score">
        {summary.headline}
      </h2>
      <p className="pr-sentence">{summary.sentence}</p>
      <p className="pr-enc">{summary.encouragement}</p>
      {best !== null && <p className="pr-best">Your best so far: {best} out of 10.</p>}
      {summary.misses.length > 0 && (
        <div className="pr-misses">
          <h3>Messages to look at again</h3>
          <ul>
            {summary.misses.map((m, i) => (
              <li key={m.id}>
                <button type="button" onClick={() => onReview(i)}>
                  <b>{m.kind === "scam" ? CATEGORY_LABEL[m.category] : "Ordinary message"}</b>
                  <span>
                    {m.text.length > 60 ? `${m.text.slice(0, 60).trimEnd()}…` : m.text}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="acts">
        <Button onClick={onAgain}>Practise again</Button>
        <Button variant="ghost" to="/check">
          Check a real message
        </Button>
      </div>
    </section>
  );
}

export const IntroSteps = () => (
  <ol className="pr-steps">
    <li>
      <span className="n" aria-hidden="true">
        1
      </span>
      <div>
        <b>Read a message</b>
        <span>Like one you might get on WhatsApp or by SMS. Numbers and names are made up.</span>
      </div>
    </li>
    <li>
      <span className="n" aria-hidden="true">
        2
      </span>
      <div>
        <b>Decide: scam or safe?</b>
        <span>Two big buttons. Take as long as you like.</span>
      </div>
    </li>
    <li>
      <span className="n" aria-hidden="true">
        3
      </span>
      <div>
        <b>See the warning signs</b>
        <span>We underline the words that give a scam away, and say what to do.</span>
      </div>
    </li>
  </ol>
);
