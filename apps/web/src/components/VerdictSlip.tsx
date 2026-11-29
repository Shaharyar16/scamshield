import { useId, useMemo, type ReactNode, type Ref } from "react";
import type { CheckResult, SpokenInput, UiLang } from "@scamshield/core";
import { numberFlags } from "../lib/flagSegments";
import { headlineFor, localFlagReason } from "../lib/verdictLabels";
import { translate, useI18n, type StringKey } from "../i18n";
import { Meter } from "./Meter";
import { ReadAloud } from "./ReadAloud";
import { SourceTag } from "./SourceTag";
import { Stamp, variantFor } from "./Stamp";

export interface VerdictSlipProps {
  result: CheckResult;
  /** The checked message. Used to number the flags in order of appearance, matching <MessageWithFlags>. */
  message?: string;
  /** Heading override; defaults to `headlineFor(result)` (the one plain, hand-written next step). */
  title?: string;
  /** Optional "What to do" body. None by default: the heading is already the one next step. */
  whatToDo?: string;
  /** Buttons row (design `.acts`). */
  actions?: ReactNode;
  /** Small grey line under the actions (design `.acts .hint`). */
  hint?: ReactNode;
  /** Content between the header and the flags, e.g. a "quick check only" banner. */
  notice?: ReactNode;
  /** Content right after the numbered flags (e.g. quick-look signs that have no quote to underline). */
  afterFlags?: ReactNode;
  animateStamp?: boolean;
  /** Override the small stamp line, e.g. "Quick check" for rules-only results. */
  stampLabel?: string;
  /** Same override as a strings key, so "Read in English instead" can say it in English. Wins over `stampLabel`. */
  stampLabelKey?: StringKey;
  /** Warning signs shown outside the numbered list (rules signs with no quote), in a language, for reading aloud. */
  extraSigns?: (lang: UiLang) => string[];
  /** "Read this to me" (Phase 9.2). On by default; off while the result is still loading. */
  readAloud?: boolean;
  /** Names known on this device, masked if the only reading voice is online. */
  names?: readonly string[];
  /** Content after the actions (e.g. feedback line). */
  footer?: ReactNode;
  /** Receives the heading, so pages can move focus to it when a result arrives. */
  headingRef?: Ref<HTMLHeadingElement>;
  className?: string;
}

/** Model and rules text use straight apostrophes ("don't"); the UI uses curly ones (QA2W-P1-02). Text only, no HTML. */
export function curly(s: string): string {
  return s.replace(/(\p{L})'(\p{L})/gu, "$1’$2");
}

/** The result card from 02-scan.html: stamp, category, heading, meter, numbered red flags, what to do, where it ran. */
export function VerdictSlip({
  result,
  message,
  title,
  whatToDo,
  actions,
  hint,
  notice,
  afterFlags,
  animateStamp,
  stampLabel,
  stampLabelKey,
  extraSigns,
  readAloud = true,
  names,
  footer,
  headingRef,
  className,
}: VerdictSlipProps) {
  const headingId = useId();
  const { t, L, lang } = useI18n();
  const stamp = L.stampFor(result.verdict, result.confidence);
  // A "safe" verdict has no warning signs to number (the model sometimes explains safety as a "flag").
  const numbered = useMemo(
    () => (result.verdict === "safe" ? [] : numberFlags(message ?? "", result.redFlags)),
    [message, result.redFlags, result.verdict],
  );
  // One plain next step per verdict (QA3-P1-03): the heading is the hand-written step for this kind of scam.
  // No second "What to do" box unless a page passes one.
  const heading = curly(title ?? headlineFor(result, lang));
  const doText = curly(whatToDo ?? "");
  const isSafe = result.verdict === "safe";
  const small = stampLabelKey ? translate(lang, stampLabelKey) : (stampLabel ?? stamp.small);
  // Read aloud exactly what the slip shows, in `l` (the UI language, or English for "Read in English instead").
  const speech = (l: UiLang): SpokenInput => ({
    verdict: result.verdict,
    confidence: result.confidence,
    category: result.category,
    stampSmall: stampLabelKey ? translate(l, stampLabelKey) : l === lang ? stampLabel : undefined,
    nextStep: curly(l === lang ? (title ?? headlineFor(result, l)) : headlineFor(result, l)),
    detail: l === lang && doText ? doText : undefined,
    reasons: [...numbered.map((f) => curly(localFlagReason(f.flag.reason, l))), ...(isSafe ? [] : (extraSigns?.(l) ?? []))],
  });

  return (
    <article className={`slip ${stamp.tone}${className ? ` ${className}` : ""}`} aria-labelledby={headingId}>
      <Stamp variant={variantFor(result.verdict)} label={small} animate={animateStamp} />
      <div className="kind">{L.categoryLabel(result.category)}</div>
      <h2 id={headingId} ref={headingRef} tabIndex={-1}>
        {heading}
      </h2>
      {/* Rules-only scores are rough: no "how sure" meter for them. */}
      {!isSafe && result.source !== "rules" && (
        // A "Check first" result never reads "Very sure": that sounds like a sure scam (QA4-P1-01).
        <Meter value={result.confidence} tone={stamp.tone} valueLabel={result.verdict === "suspicious" ? t("meter.notSureCheckFirst") : undefined} />
      )}
      {readAloud && <ReadAloud build={speech} names={names} />}
      {notice}
      {numbered.length > 0 ? (
        <ol className="flags" aria-label={t("slip.warningSigns")}>
          {numbered.map((f) => (
            <li key={f.n}>
              <b aria-hidden="true">{f.n}</b>
              <span>
                <span className="vh">{t("slip.warningSignN", { n: f.n })}</span>
                {curly(localFlagReason(f.flag.reason, lang))}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        isSafe && <p className="slip-none">{t("slip.none")}</p>
      )}
      {afterFlags}
      {doText && (
        <div className="do">
          <h3>{t("slip.whatToDo")}</h3>
          <p>{doText}</p>
        </div>
      )}
      {(actions || hint) && (
        <div className="acts">
          {actions}
          {hint && <div className="hint">{hint}</div>}
        </div>
      )}
      {footer}
      <div className="slip-meta">
        <span>{t("slip.where")}</span>
        <SourceTag source={result.source} latencyMs={result.latencyMs} />
      </div>
    </article>
  );
}
