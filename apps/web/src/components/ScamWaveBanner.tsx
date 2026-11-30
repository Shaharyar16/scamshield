import { useEffect, useState } from "react";
import { Link } from "react-router";
import {
  SCAM_WAVE_STRINGS,
  aggregateReports,
  pickScamWave,
  reportLiteFrom,
  scamWaveDismissKey,
  scamWaveText,
  type ReportLite,
  type ScamWave,
} from "@scamshield/core";
import { useI18n } from "../i18n";
import { useConfig } from "../lib/config";
import { localTzOffset } from "../lib/community";

const DISMISS_KEY = "scamshield.scamWave.hidden";
const DAY = 86_400_000;
const WAVE_TIMEOUT_MS = 10_000;

function hiddenKey(): string | null {
  try {
    return localStorage.getItem(DISMISS_KEY);
  } catch {
    return null;
  }
}

/** One read of the 14-day window of masked reports (the same query as the board, no listener). */
async function loadReports(): Promise<ReportLite[]> {
  const [{ collection, getDocs, getFirestore, limit, orderBy, query, Timestamp, where }, { app }] = await Promise.all([
    import("firebase/firestore"),
    import("../lib/firebase"),
  ]);
  const q = query(
    collection(getFirestore(app), "reports"),
    where("createdAt", ">=", Timestamp.fromMillis(Date.now() - 14 * DAY)),
    orderBy("createdAt", "desc"),
    limit(500),
  );
  const snap = await getDocs(q);
  const out: ReportLite[] = [];
  for (const d of snap.docs) {
    const ts = d.get("createdAt") as { toMillis?: () => number } | null | undefined;
    const r = reportLiteFrom(
      { category: d.get("category"), maskedText: d.get("maskedText"), site: d.get("site"), language: d.get("language"), seed: d.get("seed") },
      typeof ts?.toMillis === "function" ? ts.toMillis() : null,
    );
    if (r) out.push(r);
  }
  return out;
}

/**
 * "Going around this week" (Phase 9.4, docs/features/scam-wave.md). Remote Config decides whether it shows
 * (scam_wave_enabled), the threshold and an optional forced category; the wave itself comes from the masked
 * community reports. Nothing about the user's own messages is read. "Hide this for a week" is kept locally.
 */
export function ScamWaveBanner() {
  const { lang } = useI18n();
  const config = useConfig();
  const { enabled, minReports } = config.scamWave;
  // Dev/e2e only: ?wave=<category> forces a wave the way scam_wave_category does in Remote Config.
  const devWave = import.meta.env.DEV ? new URLSearchParams(window.location.search).get("wave") : null;
  const category = devWave ?? config.scamWave.category;
  const [wave, setWave] = useState<ScamWave | null>(null);
  const [hidden, setHidden] = useState<string | null>(hiddenKey);

  useEffect(() => {
    if (!enabled || !config.communityEnabled) {
      setWave(null);
      return;
    }
    let live = true;
    const cfg = { enabled, minReports, category };
    // An ad blocker can block Firestore without an error (the SDK keeps retrying): give up quietly after 10 s.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("timeout")), WAVE_TIMEOUT_MS)));
    Promise.race([loadReports(), timeout])
      .finally(() => clearTimeout(timer))
      .then((reports) => {
        if (live) setWave(pickScamWave(aggregateReports(reports.filter((r) => !r.seed), Date.now(), localTzOffset()), cfg));
      })
      .catch(() => {
        // Offline or blocked: a forced wave can still show without counts.
        if (live) setWave(pickScamWave({ rows: [] }, cfg));
      });
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [enabled, minReports, category, config.communityEnabled]);

  if (!wave) return null;
  const key = scamWaveDismissKey(wave.category, Date.now(), localTzOffset());
  if (hidden === key) return null;
  const S = SCAM_WAVE_STRINGS[lang];
  const text = scamWaveText(wave, lang);
  const hide = () => {
    try {
      localStorage.setItem(DISMISS_KEY, key);
    } catch {
      /* private window: hide for this visit only */
    }
    setHidden(key);
  };

  return (
    <aside className="wave-banner" aria-label={text.title} data-testid="scam-wave">
      <div className="wave-text">
        <b>{text.title}</b>
        <span>
          {text.body} {text.nextStep}
        </span>
        <Link to="/community" className="wave-link">
          {S.SEE_BOARD}
        </Link>
      </div>
      <button type="button" className="wave-hide link-btn" onClick={hide}>
        {S.DISMISS}
      </button>
    </aside>
  );
}
