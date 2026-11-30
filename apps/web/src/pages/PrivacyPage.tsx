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
import { useI18n } from "../i18n";
import "./privacy.css";

type Key = Exclude<keyof Settings, "updatedAt">;

export default function PrivacyPage() {
  const [settings, save] = useSettings();
  const model = useModelStatus();
  const storageOk = useMemo(() => settingsStorageAvailable(), []);
  const cloudPaused = !useConfig().cloudEscalationEnabled;
  const [saved, setSaved] = useState<Key | null>(null);
  const { t } = useI18n();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function set(key: Key, value: boolean) {
    const r = save({ [key]: value });
    clearTimeout(timer.current);
    if (r.persisted === false) return;
    setSaved(key);
    timer.current = setTimeout(() => setSaved(null), 2000);
  }
  const status = (k: Key) => (saved === k ? t("privacy.saved") : "");

  return (
    <div className="page privacy-page">
      <h1>
        {t("privacy.h1")} <span className="h1-line">{t("privacy.h1Line")}</span>
      </h1>
      <p className="sub">{t("privacy.sub")}</p>

      <div className="privacy-cols">
        <PrivacyColumns />
      </div>

      <section className="set" aria-labelledby="choices-title">
        <div>
          <h2 id="choices-title">{t("privacy.choices")}</h2>
          <p>{t("privacy.choicesBody")}</p>
          <p className="set-note">{t("privacy.offline")}</p>
          <p className="set-note">{t("privacy.extNote")}</p>
          <p className="set-note">{t("privacy.extNotify")}</p>
          {!storageOk && (
            <p className="set-warn" role="alert">
              {t("privacy.storageWarn")}
            </p>
          )}
        </div>
        <div>
          <Toggle
            checked={settings.askBeforeCloud}
            onChange={(v) => set("askBeforeCloud", v)}
            label={t("privacy.askLabel")}
            description={t("privacy.askDesc")}
            status={status("askBeforeCloud")}
            note={cloudPaused ? t("privacy.askPaused") : undefined}
          />
          <Toggle
            checked={settings.cloudWhileDownloading}
            onChange={(v) => set("cloudWhileDownloading", v)}
            label={t("privacy.downloadLabel")}
            description={t("privacy.downloadDesc")}
            status={status("cloudWhileDownloading")}
            note={model.status === "unavailable" ? t("privacy.downloadNa") : undefined}
          />
          <Toggle
            checked={settings.shareReports}
            onChange={(v) => set("shareReports", v)}
            label={t("privacy.shareLabel")}
            description={t("privacy.shareDesc")}
            status={status("shareReports")}
          />
          <Toggle
            checked={settings.largeText}
            onChange={(v) => set("largeText", v)}
            label={t("privacy.largeLabel")}
            description={t("privacy.largeDesc")}
            status={status("largeText")}
          />
          <div className="opt history-row">
            <div>
              <b>{t("privacy.history")}</b>
              <span>{t("privacy.historyDesc")}</span>
            </div>
            <Button to="/history?confirm=delete-all" variant="ghost" size="sm">
              {t("privacy.deleteHistory")}
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
