// /practice: "Spot the scam" (docs/features/practice.md). Fully local: messages are written by Gemini Nano on this
// laptop (runOnDevice only) or come from the bundled practice set. No Firestore, no cloud, scores in localStorage.
import { useCallback, useEffect, useRef, useState } from "react";
import { summarizeRound, type PracticeItem, type PracticeKind, type RoundAnswer } from "@scamshield/core";
import { Button } from "../components/Button";
import { useModelStatus } from "../hooks/useModelStatus";
import { createRound, readPracticeStats, recordRound, type OnDeviceModels, type RoundController } from "../lib/practice";
import {
  FeedbackSlip,
  IntroSteps,
  MessageSkeleton,
  ModelLine,
  PRACTICE_COPY,
  PracticeMessage,
  Progress,
  QuestionPanel,
  SummaryView,
  WaitingPanel,
  liveFeedback,
} from "./practice/PracticeViews";
import { useI18n } from "../i18n";
import "./practice/practice.css";

type Phase = "intro" | "waiting" | "question" | "feedback" | "summary" | "review" | "error";

/** Only the two on-device functions are taken from the adapters: this page can't reach the cloud paths. */
async function loadModels(): Promise<OnDeviceModels | null> {
  try {
    const { adapters } = await import("../lib/firebase");
    return { isOnDeviceAvailable: adapters.isOnDeviceAvailable, runOnDevice: adapters.runOnDevice };
  } catch {
    return null;
  }
}

const NO_MODEL: OnDeviceModels = {
  isOnDeviceAvailable: async () => false,
  runOnDevice: async () => {
    throw new Error("No on-device model");
  },
};

function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export default function PracticePage() {
  const model = useModelStatus();
  const { t, lang } = useI18n();
  const [phase, setPhase] = useState<Phase>("intro");
  const [index, setIndex] = useState(0);
  const [item, setItem] = useState<PracticeItem | null>(null);
  const [answers, setAnswers] = useState<RoundAnswer[]>([]);
  const [review, setReview] = useState<number | null>(null);
  const [live, setLive] = useState("");
  const [best, setBest] = useState<number | null>(() => readPracticeStats()?.bestScore ?? null);
  const round = useRef<RoundController | null>(null);
  const token = useRef(0);
  const onDeviceRound = useRef(false);
  const feedbackRef = useRef<HTMLHeadingElement>(null);
  const summaryRef = useRef<HTMLHeadingElement>(null);
  const questionRef = useRef<HTMLDivElement>(null);
  const slipWrapRef = useRef<HTMLDivElement>(null);

  // Load the font weights the round uses (stamp 900, buttons 600) while the intro is open, so that from
  // "Start practising" to the summary the page makes no network request at all and works offline.
  useEffect(() => {
    try {
      void document.fonts?.load("900 20px Bitter");
      void document.fonts?.load("600 16px 'Fira Sans'");
    } catch {
      /* fonts API missing: system fallback is fine */
    }
  }, []);

  const show = useCallback(async (i: number) => {
    const r = round.current;
    if (!r) return;
    const my = ++token.current;
    if (!r.isReady(i)) setPhase("waiting");
    try {
      const next = await r.get(i);
      if (my !== token.current) return;
      setIndex(i);
      setItem(next);
      setPhase("question");
      // Write the next one while this one is being read.
      r.prefetch(i + 1);
    } catch (e) {
      console.warn("Practice: could not load a message", e);
      if (my === token.current) setPhase("error");
    }
  }, []);

  async function start() {
    setAnswers([]);
    setReview(null);
    setLive("");
    setIndex(0);
    setItem(null);
    setPhase("waiting");
    const onDevice = model.status === "available";
    onDeviceRound.current = onDevice;
    const models = onDevice ? ((await loadModels()) ?? NO_MODEL) : NO_MODEL;
    round.current = createRound(models, { onDevice });
    round.current.prefetch(0);
    void show(0);
  }

  function answer(a: PracticeKind) {
    if (!item) return;
    setAnswers((prev) => [...prev, { item, answer: a }]);
    setLive(liveFeedback(item, a, lang));
    setPhase("feedback");
  }

  // Focus the feedback heading and bring the slip into view (phones: it sits under the message).
  useEffect(() => {
    if (phase === "feedback" || phase === "review") {
      feedbackRef.current?.focus({ preventScroll: true });
      if (window.matchMedia?.("(max-width: 1000px)").matches)
        slipWrapRef.current?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
    }
    if (phase === "summary") summaryRef.current?.focus();
    if (phase === "question") questionRef.current?.querySelector<HTMLElement>("#pr-q")?.focus({ preventScroll: true });
  }, [phase, index, review]);

  function next() {
    const total = round.current?.slots.length ?? 10;
    if (index + 1 >= total) {
      const s = summarizeRound(answers);
      setBest(recordRound(s.score).bestScore);
      setPhase("summary");
      return;
    }
    void show(index + 1);
  }

  const score = answers.filter((a) => a.item.kind === a.answer).length;
  const total = round.current?.slots.length ?? 10;
  const summary = phase === "summary" || phase === "review" ? summarizeRound(answers) : null;
  const missAnswers = answers.filter((a) => a.item.kind !== a.answer);

  // ---------- intro ----------
  if (phase === "intro") {
    return (
      <div className="page pr pr-intro">
        <section>
          <h1>{t(PRACTICE_COPY.title)}</h1>
          <p className="sub">{t(PRACTICE_COPY.sub)}</p>
          <p className="pr-body">{t(PRACTICE_COPY.body)}</p>
          <div className="pr-start">
            <Button onClick={() => void start()} className="pr-start-btn">
              {t("pr.start")}
            </Button>
          </div>
          <ModelLine status={model.status} />
          {best !== null && <p className="pr-best">{t("pr.best", { n: best })}</p>}
        </section>
        <aside className="pr-how" aria-label={t("pr.howAria")}>
          <IntroSteps />
        </aside>
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div className="page pr">
        <h1>{t(PRACTICE_COPY.title)}</h1>
        <div className="state-box card pr-error" role="alert">
          <h2>{t(PRACTICE_COPY.error)}</h2>
          <div className="state-acts">
            <Button size="sm" onClick={() => window.location.reload()}>
              {t("pr.reload")}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // ---------- summary / review ----------
  if (phase === "summary" || (phase === "review" && review === null)) {
    return (
      <div className="page pr">
        <h1>{t(PRACTICE_COPY.title)}</h1>
        <SummaryView
          summary={summary!}
          best={best}
          headingRef={summaryRef}
          onReview={(i) => {
            setReview(i);
            setPhase("review");
          }}
          onAgain={() => void start()}
        />
      </div>
    );
  }

  if (phase === "review" && review !== null) {
    const a = missAnswers[review];
    return (
      <div className="page pr pr-grid">
        <section className="pr-left">
          <h1>{t(PRACTICE_COPY.title)}</h1>
          <p className="pr-review-note">{t("pr.reviewNote")}</p>
          <PracticeMessage item={a.item} reveal />
        </section>
        <div className="pr-right" ref={slipWrapRef}>
          <FeedbackSlip
            ref={feedbackRef}
            item={a.item}
            answer={a.answer}
            action={
              <Button
                onClick={() => {
                  setReview(null);
                  setPhase("summary");
                }}
              >
                {t("pr.backScore")}
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  // ---------- round ----------
  const last = index + 1 >= total;
  const current = answers[index];
  return (
    <div className="page pr pr-grid">
      <section className="pr-left">
        <h1>{t(PRACTICE_COPY.title)}</h1>
        <Progress index={index} total={total} score={score} />
        {phase === "waiting" || !item ? <MessageSkeleton /> : <PracticeMessage item={item} reveal={phase === "feedback"} />}
      </section>
      <div className="pr-right" ref={phase === "feedback" ? slipWrapRef : questionRef}>
        {phase === "waiting" || !item ? (
          <WaitingPanel generating={onDeviceRound.current} />
        ) : phase === "question" ? (
          <QuestionPanel onAnswer={answer} />
        ) : (
          current && (
            <FeedbackSlip
              ref={feedbackRef}
              item={current.item}
              answer={current.answer}
              animate
              action={<Button onClick={next}>{last ? t("pr.seeScore") : t("pr.next")}</Button>}
            />
          )
        )}
      </div>
      <p className="vh" role="status" aria-live="polite">
        {live}
      </p>
    </div>
  );
}
