import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { spokenSummary, type SpokenInput, type UiLang } from "@scamshield/core";
import { useI18n } from "../i18n";
import {
  getVoicesSnapshot,
  readerOwner,
  speechSupported,
  startReading,
  stopReading,
  stopReadingFor,
  subscribeReader,
  subscribeVoices,
  voiceFor,
  voicesReady,
} from "../lib/readAloud";
import { Button } from "./Button";
import { SpeakerIcon, StopIcon } from "./Icons";

export interface ReadAloudProps {
  /** What the verdict shows, in a given language (the UI language, or English for "Read in English instead"). */
  build: (lang: UiLang) => SpokenInput;
  /** Names known on this device, masked too if the only voice is an online one. */
  names?: readonly string[];
  className?: string;
}

const EMPTY: SpeechSynthesisVoice[] = [];

/**
 * "Read this to me" on a verdict (Phase 9.2). Hidden when the browser has no speechSynthesis. Toggles to "Stop reading";
 * stops on unmount (navigation, new check) and on a language switch. No Urdu voice: a calm note and "Read in English
 * instead". An online-only voice: a small note, and names and numbers are masked before the browser gets the text.
 */
export function ReadAloud({ build, names, className }: ReadAloudProps) {
  const { t, lang } = useI18n();
  const id = useId();
  const supported = speechSupported();
  const voices = useSyncExternalStore(subscribeVoices, supported ? getVoicesSnapshot : () => EMPTY, () => EMPTY);
  const reading = useSyncExternalStore(subscribeReader, readerOwner, () => null) === id;
  /** The language that had no voice when pressed. */
  const [missing, setMissing] = useState<UiLang | null>(null);

  useEffect(() => () => stopReadingFor(id), [id]);
  useEffect(() => {
    stopReadingFor(id);
    setMissing(null);
  }, [id, lang]);

  if (!supported) return null;

  const pick = voiceFor(lang, voices);
  const english = voiceFor("en", voices);

  const start = async (l: UiLang) => {
    const list = await voicesReady();
    const p = voiceFor(l, list);
    if (!p) {
      setMissing(l);
      return;
    }
    setMissing(null);
    startReading(id, spokenSummary(build(l), l, { online: p.online, names }), p.voice);
  };

  return (
    <div className={`read-aloud${className ? ` ${className}` : ""}`}>
      <Button
        variant="ghost"
        size="sm"
        icon={reading ? <StopIcon /> : <SpeakerIcon />}
        onClick={() => (reading ? stopReading() : void start(lang))}
      >
        {reading ? t("read.stop") : t("read.button")}
      </Button>
      {pick?.online && !missing && <span className="read-note">{t("read.online")}</span>}
      {missing && (
        <div className="read-missing" role="status">
          <p>{missing === "ur" ? t("read.noUrdu") : t("read.noVoice")}</p>
          {missing === "ur" && english && (
            <Button variant="ghost" size="sm" icon={<SpeakerIcon />} onClick={() => void start("en")}>
              {t("read.inEnglish")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
