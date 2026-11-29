import { useId } from "react";
import { useI18n } from "../../i18n";
import { Button } from "../../components/Button";
import { MaskedText } from "../../components/MaskedText";
import { SourceTag } from "../../components/SourceTag";
import { Stamp, variantFor } from "../../components/Stamp";
import { CloudIcon } from "../../components/Icons";
import type { HistoryRecord } from "../../lib/history";
import { HISTORY_SITE_LABEL, formatCheckTime, historyTitle } from "./format";
import { localFlagReason, shownVerdict } from "../../lib/verdictLabels";

/** "ur" when Arabic-script letters are more than half the letters, so screen readers pick an Urdu voice (QA6-P1-05). */
function urduLang(text: string): "ur" | undefined {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const arabic = text.match(/\p{Script=Arabic}/gu)?.length ?? 0;
  return letters > 0 && arabic * 2 > letters ? "ur" : undefined;
}

export interface HistoryRowProps {
  record: HistoryRecord;
  now: number;
  open: boolean;
  onToggle: () => void;
  onDelete: () => void;
}

/** One past check: a button that expands to reasons, advice and "Delete this check". */
export function HistoryRow({ record: r, now, open, onToggle, onDelete }: HistoryRowProps) {
  const id = useId();
  const panelId = `${id}-panel`;
  const previewId = `${id}-preview`;
  const { t, L, lang } = useI18n();
  const time = formatCheckTime(r.createdAt, now, lang);
  const site = r.site === "web" || !HISTORY_SITE_LABEL[r.site] ? t("hist.site.web") : HISTORY_SITE_LABEL[r.site];
  const category = historyTitle(r.category, r.flagReasons, lang);
  // Saved advice is the model's own words (shown as saved); the fallback is core's fixed next step in the UI language.
  const advice = r.advice || L.defaultNextStep(r.verdict) || "";

  return (
    <li className={`hrow-item${open ? " open" : ""}`}>
      <button
        type="button"
        className="hrow"
        aria-expanded={open}
        aria-controls={panelId}
        aria-describedby={previewId}
        onClick={onToggle}
      >
        <span className="hrow-stamp">
          <Stamp variant={variantFor(shownVerdict(r.verdict, r.kind === "screenshot"))} size="sm" />
          <span className="vh">. </span>
        </span>
        <span className="hrow-body">
          {/* Same structure for every verdict: stamp, then the title (QA4-P2-08). The stamp is an image whose name
              says the verdict ("Verdict: Check first"), and its text passes contrast (QA1-AXE-02). */}
          <span className="hrow-cat">
            {category}
            <span className="vh">. </span>
          </span>
          {/* The name comes from the visible text (axe label-content-name-mismatch); the long preview is read as
              the description instead of being part of the name. */}
          <span className="hrow-preview" id={previewId} dir="auto" lang={urduLang(r.preview)} aria-hidden="true">
            <MaskedText text={r.preview} />
          </span>
        </span>
        <span className="hrow-meta">
          <span className="hrow-time">{time}</span>
          <span className="vh">, </span>
          <span className="hrow-site">{site}</span>
          <span className="vh">, </span>
          {r.source === "rules" ? <span className="hrow-quick">{t("result.quickStamp")}</span> : <SourceTag source={r.source} />}
        </span>
        <span className="hrow-chev" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </span>
      </button>
      <div className="hpanel" id={panelId} hidden={!open}>
        {r.flagReasons.length > 0 && (
          <div className="hpanel-sec">
            <h3>{t("hist.warningSigns")}</h3>
            <ol className="hflags">
              {r.flagReasons.map((reason, i) => (
                <li key={i}>
                  <span className="hflag-n" aria-hidden="true">
                    {i + 1}
                  </span>
                  <MaskedText text={localFlagReason(reason, lang)} />
                </li>
              ))}
            </ol>
          </div>
        )}
        {advice && (
          <div className="hpanel-do">
            <h3>{t("slip.whatToDo")}</h3>
            <p>
              <MaskedText text={advice} />
            </p>
          </div>
        )}
        {r.secondOpinionTitle && (
          <p className="hpanel-op">
            <span className="tag cloud">
              <CloudIcon />
              {t("explain.tag")}
            </span>
            <MaskedText text={r.secondOpinionTitle} />
          </p>
        )}
        <div className="hpanel-foot">
          {r.source === "rules" ? (
            <SourceTag source="rules" latencyMs={r.latencyMs} />
          ) : (
            <SourceTag source={r.source} latencyMs={r.latencyMs} />
          )}
          <Button variant="ghost" size="sm" onClick={onDelete}>
            {t("hist.deleteOne")}
          </Button>
        </div>
      </div>
    </li>
  );
}
