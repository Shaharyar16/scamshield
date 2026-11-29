// /privacy. Spec: docs/features/privacy-settings.md. Design: docs/design/08-privacy.html.
// Settings live in this browser only (localStorage "scamshield.settings.v1"); each switch saves at once.
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../components/Button";
import { PrivacyColumns } from "../components/PrivacyColumns";
import { Toggle } from "../components/Toggle";
import { useModelStatus } from "../hooks/useModelStatus";
import { useSettings } from "../hooks/useSettings";
import { useConfig } from "../lib/config";
import { settingsStorageAvailable, type Settings } from "../lib/settings";
import "./privacy.css";

type Key = Exclude<keyof Settings, "updatedAt">;

export default function PrivacyPage() {
  const [settings, save] = useSettings();
  const model = useModelStatus();
  const storageOk = useMemo(() => settingsStorageAvailable(), []);
  const cloudPaused = !useConfig().cloudEscalationEnabled;
  const [saved, setSaved] = useState<Key | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function set(key: Key, value: boolean) {
    const r = save({ [key]: value });
    clearTimeout(timer.current);
    if (r.persisted === false) return;
    setSaved(key);
    timer.current = setTimeout(() => setSaved(null), 2000);
  }
  const status = (k: Key) => (saved === k ? "Saved" : "");

  return (
    <div className="page privacy-page">
      <h1>
        Your chats stay on your laptop. <span className="h1-line">Here&rsquo;s exactly what doesn&rsquo;t.</span>
      </h1>
      <p className="sub">
        ScamShield is built so the private part happens on your device. The cloud only sees what you allow, and only after
        numbers and the names we recognise have been masked. With the default setting, you see that text before it goes.
      </p>

      <div className="privacy-cols">
        <PrivacyColumns />
      </div>

      <section className="set" aria-labelledby="choices-title">
        <div>
          <h2 id="choices-title">Your choices</h2>
          <p>Change these any time. They&rsquo;re saved in this browser, for this website.</p>
          <p className="set-note">The ScamShield extension keeps its own copy of these choices for now.</p>
          {!storageOk && (
            <p className="set-warn" role="alert">
              We couldn&rsquo;t save your choices in this browser. They&rsquo;ll go back to the defaults when you close this tab.
            </p>
          )}
        </div>
        <div>
          <Toggle
            checked={settings.askBeforeCloud}
            onChange={(v) => set("askBeforeCloud", v)}
            label="Ask me before getting a second opinion"
            description="Otherwise unsure messages are sent automatically, masked"
            status={status("askBeforeCloud")}
            note={cloudPaused ? "Second opinions are paused for everyone right now, so this has no effect at the moment." : undefined}
          />
          <Toggle
            checked={settings.cloudWhileDownloading}
            onChange={(v) => set("cloudWhileDownloading", v)}
            label="Use the cloud while the on-device model downloads"
            description="Masked messages are checked in the cloud until Gemini Nano is ready"
            status={status("cloudWhileDownloading")}
            note={
              model.status === "unavailable"
                ? "This laptop can’t run Gemini Nano, so this switch doesn’t apply. To approve each cloud check yourself, turn on “Ask me before getting a second opinion”."
                : undefined
            }
          />
          <Toggle
            checked={settings.shareReports}
            onChange={(v) => set("shareReports", v)}
            label="Share masked scam reports with the community"
            description="Helps others spot the same scam. Your own name and number are never included"
            status={status("shareReports")}
          />
          <Toggle
            checked={settings.largeText}
            onChange={(v) => set("largeText", v)}
            label="Large text"
            description="Makes words and buttons bigger across ScamShield"
            status={status("largeText")}
          />
          <div className="opt history-row">
            <div>
              <b>Your history</b>
              <span>Kept only on this laptop</span>
            </div>
            <Button to="/history?confirm=delete-all" variant="ghost" size="sm">
              Delete my history
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
