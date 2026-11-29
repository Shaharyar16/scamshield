import { useMemo } from "react";
import type { RedFlag } from "@scamshield/core";
import { numberFlags, segmentMessage } from "../lib/flagSegments";
import { messageTextProps } from "../lib/textDirection";
import { useT } from "../i18n";

export interface MessageWithFlagsProps {
  text: string;
  redFlags: readonly RedFlag[];
  /** Optional "SMS from …, today at 9:14 AM" line above the text (design `.from`). */
  from?: string;
  className?: string;
}

/**
 * The message as the user got it, with each red-flag quote underlined and numbered
 * (`mark.flag` + `sup`). Numbers match <VerdictSlip>'s list because both use numberFlags().
 * Renders text nodes only: no HTML from the message or the model is ever interpreted.
 */
export function MessageWithFlags({ text, redFlags, from, className }: MessageWithFlagsProps) {
  const t = useT();
  const segments = useMemo(() => segmentMessage(text, numberFlags(text, redFlags)), [text, redFlags]);
  return (
    <div className={`msg msg-read${className ? ` ${className}` : ""}`}>
      {from && <div className="from">{from}</div>}
      {/* dir="auto" + lang="ur" for Urdu script, so it reads right to left with the right voice (QA6-P1-05). */}
      <p className="msg-text" {...messageTextProps(text)}>
        {segments.map((s, i) =>
          s.kind === "text" ? (
            <span key={i}>{s.text}</span>
          ) : (
            <mark key={i} className="flag">
              {s.text}
              <sup>
                <span className="vh">{t("msg.warningSign")}</span>
                {s.n}
              </sup>
            </mark>
          ),
        )}
      </p>
    </div>
  );
}
