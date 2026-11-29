// "Ask family before you pay" on the warning card (Phase 9.3, docs/features/ask-family.md). Shared by the WhatsApp
// and Gmail controllers. We are already inside WhatsApp / Gmail, so the masked text is copied and the user pastes it
// into a family chat (no wa.me, no share sheet). Nothing is sent to a server; nothing sensitive is logged.

import { buildAskFamilyMessage, canAskFamily, detectNames, type CheckResult, type UiLang } from "@scamshield/core";
import type { AskFamilyResponse } from "../lib/messages.ts";

export interface AskFamilyDeps {
  /** SW -> offscreen: the masked text, built next to the raw text with Gemini Nano's names (preferred). */
  askFamily?(id: string, lang: UiLang): Promise<AskFamilyResponse>;
}

/**
 * The masked share text, or null (show nothing). The offscreen document builds it with Gemini Nano's names and the
 * user's hidden words; only if it no longer remembers the message (e.g. it was restarted) or can't be reached is it
 * built here, from the text this content script already has, with core's local name detector. Core refuses
 * (PrivacyViolation) if any detail would remain: then null, and nothing is shown.
 */
export async function askFamilyText(
  o: { id: string; text: string; result: Pick<CheckResult, "verdict" | "category">; lang: UiLang },
  deps: AskFamilyDeps,
): Promise<string | null> {
  if (!canAskFamily(o.result)) return null;
  if (deps.askFamily) {
    let res: AskFamilyResponse | null = null;
    try {
      res = await deps.askFamily(o.id, o.lang);
    } catch {
      res = null;
    }
    if (res?.ok) return res.text;
    // A refusal from the offscreen document stands; only "forgot it" / unreachable falls back.
    if (res && res.error !== "unknown_message") return null;
  }
  try {
    return buildAskFamilyMessage(o.text, o.result, detectNames(o.text), o.lang)?.text ?? null;
  } catch {
    return null;
  }
}

/** Copies `text` from the click: the async Clipboard API, else a hidden textarea + execCommand("copy"). */
export async function copyText(text: string, doc: Document): Promise<boolean> {
  const nav = doc.defaultView?.navigator;
  try {
    if (nav?.clipboard?.writeText) {
      await nav.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* blocked (no focus / permission): try the fallback */
  }
  const ta = doc.createElement("textarea");
  try {
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.setAttribute("aria-hidden", "true");
    ta.style.cssText = "position:fixed;top:0;left:-9999px;opacity:0;pointer-events:none";
    doc.body.appendChild(ta);
    ta.focus();
    ta.select();
    return doc.execCommand?.("copy") === true;
  } catch {
    return false;
  } finally {
    ta.remove();
  }
}
