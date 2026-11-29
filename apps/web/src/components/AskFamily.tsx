import { useState } from "react";
import { ASK_FAMILY_STRINGS, buildAskFamilyMessage, canAskFamily, whatsappShareUrl, type CheckResult } from "@scamshield/core";
import { useI18n } from "../i18n";
import { Button } from "./Button";

export interface AskFamilyProps {
  /** The raw message. It is masked here, on this device; only the masked summary leaves through the user's share. */
  message: string;
  result: Pick<CheckResult, "verdict" | "category">;
  names?: readonly string[];
  hidden?: readonly string[];
}

/** True on phones and tablets, where the system share sheet is the natural way to reach WhatsApp. */
function prefersShareSheet(): boolean {
  try {
    return typeof navigator.share === "function" && window.matchMedia("(pointer: coarse)").matches;
  } catch {
    return false;
  }
}

/**
 * "Ask family before you pay" (Phase 9.3, docs/features/ask-family.md). Scam and check-first verdicts only.
 * Phones: the share sheet. Laptops: copies the masked summary and opens WhatsApp's share link (no number; the user
 * picks the chat). Never the raw message: core buildAskFamilyMessage masks it and drops links.
 */
export function AskFamily({ message, result, names = [], hidden = [] }: AskFamilyProps) {
  const { lang } = useI18n();
  const [copied, setCopied] = useState(false);
  if (!canAskFamily(result)) return null;
  const S = ASK_FAMILY_STRINGS[lang];

  const onClick = async () => {
    let m: ReturnType<typeof buildAskFamilyMessage>;
    try {
      m = buildAskFamilyMessage(message, result, names, lang, hidden);
    } catch {
      return; // Masking guard refused: share nothing.
    }
    if (!m) return;
    if (prefersShareSheet()) {
      try {
        await navigator.share({ title: S.SHARE_TITLE, text: m.text });
        return;
      } catch (e) {
        if ((e as DOMException)?.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(m.text);
    } catch {
      /* clipboard blocked: the WhatsApp link still carries the text */
    }
    window.open(whatsappShareUrl(m.text), "_blank", "noopener,noreferrer");
    setCopied(true);
  };

  return (
    <>
      <Button variant="ghost" size="sm" onClick={onClick} data-testid="ask-family">
        {S.BUTTON}
      </Button>
      {copied && (
        <span className="ask-family-done" role="status">
          {S.COPIED}
        </span>
      )}
    </>
  );
}
