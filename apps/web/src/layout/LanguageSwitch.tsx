import { UI_LANGS, UI_LANG_META } from "@scamshield/core";
import { useI18n } from "../i18n";

/**
 * "English | اردو" (Phase 9.1). Two toggle buttons with aria-pressed inside a labelled group; each name is shown
 * in its own script and marked with its own lang, so screen readers say it in the right voice. Saves at once.
 */
export function LanguageSwitch({ className }: { className?: string }) {
  const { lang, setLang, t } = useI18n();
  return (
    <div className={`lang-switch${className ? ` ${className}` : ""}`} role="group" aria-label={t("shell.language")}>
      {UI_LANGS.map((l) => {
        const meta = UI_LANG_META[l];
        const on = l === lang;
        return (
          <button
            key={l}
            type="button"
            className={on ? "on" : undefined}
            aria-pressed={on}
            lang={meta.lang}
            dir={meta.dir}
            onClick={() => {
              if (!on) setLang(l);
            }}
          >
            {meta.nativeName}
          </button>
        );
      })}
    </div>
  );
}
