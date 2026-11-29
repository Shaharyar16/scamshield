// Landing page. Spec: docs/features/landing.md. Design: docs/design/01-landing.html.
// Copy is deliberately more careful than the design: chats stay on the laptop, but a second opinion
// (masked) can be sent; offline only works once Gemini Nano is ready; the extension isn't in a store.
import { useEffect, useId, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { Button } from "../components/Button";
import { ChromeIcon, DownloadIcon, LaptopIcon } from "../components/Icons";
import { PrivacyColumns } from "../components/PrivacyColumns";
import { SourceTag } from "../components/SourceTag";
import { Stamp } from "../components/Stamp";
import { useModelStatus } from "../hooks/useModelStatus";
import { EXAMPLES, exampleLabelKey } from "../lib/examples";
import { ANDROID_LITE_APK_URL, EXTENSION_ZIP_URL, REPO_URL } from "../lib/links";
import { useI18n } from "../i18n";
import "./landing.css";

const TRY_EXAMPLES = [
  // Same names as the /check example buttons (QA3-P2-16).
  ...["s01", "s04"].map((id) => {
    const e = EXAMPLES.find((x) => x.id === id)!;
    return { id: e.id, text: e.text };
  }),
  // fixture n09
  { id: "ordinary", text: "Meeting moved to 3 PM in room 204. Agenda: sprint review and demo planning." },
];

/** Hand the text to the shared check session (loaded lazily, so the landing stays light) and open /check. */
async function startFromLanding(text: string, go: (path: string) => void) {
  await import("../hooks/useCheckSession"); // wires the real adapters
  const { startCheck } = await import("../lib/checkSession");
  void startCheck(text);
  go("/check");
}

function ModelLine() {
  const { status } = useModelStatus();
  const { t } = useI18n();
  if (status === "available")
    return (
      <p className="model-line">
        <SourceTag source="on-device" label={t("landing.modelReady")} />
      </p>
    );
  if (status === "downloading") return <p className="model-line">{t("landing.modelDownloading")}</p>;
  if (status === "unavailable") return <p className="model-line">{t("landing.modelUnavailable")}</p>;
  if (status === "downloadable") return <p className="model-line">{t("landing.modelDownloadable")}</p>;
  return null;
}

export default function LandingPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [text, setText] = useState("");
  const tryId = useId();
  const { t, tx, L } = useI18n();

  // Anchor links (#how, #try, #privacy, #install) move focus to the section heading.
  useEffect(() => {
    if (!location.hash) return;
    const el = document.getElementById(location.hash.slice(1));
    el?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  }, [location.hash, location.key]);

  function onTry(e: FormEvent) {
    e.preventDefault();
    const msg = text.trim();
    if (!msg) return;
    void startFromLanding(msg, navigate);
  }

  return (
    <div className="landing">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <h1 id="hero-title">{t("landing.h1")}</h1>
          <p className="lede">{t("landing.lede")}</p>
          <div className="ctas">
            <Button to="/check">{t("nav.check")}</Button>
            <Button to="/#install" variant="ghost" className="ur-tall" icon={<ChromeIcon />}>
              {t("landing.ctaExtension")}
            </Button>
          </div>
          <p className="fine">{t("landing.fine")}</p>
          <p className="judges-link">
            <Link to="/judges">{t("landing.judges")}</Link>
          </p>
          <ModelLine />
        </div>

        <div className="sheet-wrap">
          <figure className="sheet" aria-label={t("landing.sheetAria")}>
            <div className="who">
              <div className="av" aria-hidden="true">
                +92
              </div>
              <div>
                <b dir="ltr">+92 311 0000482</b>
                <span>{t("landing.notInContacts")}</span>
              </div>
            </div>
            <div className="bub-wrap">
              <p className="bub" dir="ltr" lang="en">
                Congratulations! Your number has won Rs 50,000 in the BISP lucky draw. Send your CNIC number and the 6‑digit
                code we just sent you before 6 PM today to claim it.
              </p>
              <Stamp variant="scam" label={L.categoryLabel("fake_prize")} rotate={-9} className="sheet-stamp" animate />
            </div>
            <figcaption className="note">
              <p className="note-h">{t("landing.noteH")}</p>
              <p>{t("landing.noteP")}</p>
              <div className="where">
                <LaptopIcon stroke="#1E7A4C" />
                {t("landing.noteWhere")}
              </div>
            </figcaption>
          </figure>
          <p className="sheet-caption">{t("landing.sheetCaption")}</p>
        </div>
      </section>

      <section className="how" id="how" aria-labelledby="how-title">
        <h2 id="how-title" tabIndex={-1}>
          {t("landing.howTitle")}
        </h2>
        <ol className="how-steps">
          <li className="step">
            <span className="n" aria-hidden="true">
              1
            </span>
            <h3>{t("landing.step1Title")}</h3>
            <p>{t("landing.step1Body")}</p>
          </li>
          <li className="step">
            <span className="n" aria-hidden="true">
              2
            </span>
            <h3>{t("landing.step2Title")}</h3>
            <p>{t("landing.step2Body")}</p>
            <SourceTag source="on-device" label={t("source.onThisLaptop")} />
          </li>
          <li className="step">
            <span className="n" aria-hidden="true">
              3
            </span>
            <h3>{t("landing.step3Title")}</h3>
            <p>{t("landing.step3Body")}</p>
            <SourceTag source="cloud" />
          </li>
        </ol>
      </section>

      <section className="try card-sec" id="try" aria-labelledby="try-title">
        <div className="sec-head">
          <h2 id="try-title" tabIndex={-1}>
            {t("landing.tryTitle")}
          </h2>
          <p>{t("landing.tryBody")}</p>
        </div>
        <form className="try-form" onSubmit={onTry}>
          <label htmlFor={tryId} className="vh">
            {t("landing.tryLabel")}
          </label>
          <textarea
            id={tryId}
            className="msg try-text"
            rows={3}
            dir="auto"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) onTry(e);
            }}
            placeholder={t("landing.tryPlaceholder")}
            spellCheck={false}
          />
          <div className="try-row">
            <Button type="submit" aria-disabled={!text.trim()}>
              {t("landing.tryButton")}
            </Button>
            {!text.trim() && <span className="try-hint">{t("landing.tryHint")}</span>}
          </div>
          <div className="try-examples">
            <span>{t("landing.tryExamples")}</span>
            {TRY_EXAMPLES.map((ex) => (
              <Button key={ex.id} variant="ghost" size="sm" onClick={() => void startFromLanding(ex.text, navigate)}>
                {t(exampleLabelKey(ex.id))}
              </Button>
            ))}
          </div>
        </form>
      </section>

      <section className="promise" id="privacy" aria-labelledby="promise-title">
        <div className="sec-head">
          <h2 id="promise-title" tabIndex={-1}>
            {t("landing.promiseTitle")}
          </h2>
        </div>
        <PrivacyColumns headingLevel={3} />
        <p className="promise-link">
          <Link to="/privacy">{t("landing.promiseLink")}</Link>
        </p>
      </section>

      <section className="install-cta" id="install" aria-labelledby="install-title">
        <div className="sec-head">
          <h2 id="install-title" tabIndex={-1}>
            {t("landing.installTitle")}
          </h2>
          <p>{t("landing.installBody")}</p>
        </div>
        <ol className="install-steps">
          <li className="step">
            <span className="n" aria-hidden="true">
              1
            </span>
            <p>{t("landing.install1")}</p>
          </li>
          <li className="step">
            <span className="n" aria-hidden="true">
              2
            </span>
            <p>{tx("landing.install2", { code: <code dir="ltr">chrome://extensions</code> })}</p>
          </li>
          <li className="step">
            <span className="n" aria-hidden="true">
              3
            </span>
            <p>{t("landing.install3")}</p>
          </li>
        </ol>
        <div className="install-acts">
          {EXTENSION_ZIP_URL ? (
            <Button href={EXTENSION_ZIP_URL} className="ur-tall" icon={<DownloadIcon />}>
              {t("landing.download")}
            </Button>
          ) : (
            <>
              <p className="install-soon">{t("landing.soon")}</p>
              <Button href={REPO_URL} target="_blank" rel="noreferrer" variant="ghost" icon={<ChromeIcon />}>
                {t("landing.openGithub")}
                <span className="vh">{t("shell.opensNewTab")}</span>
              </Button>
            </>
          )}
          <p className="install-note">{t("landing.installNote")}</p>
          {/* Static practice pages (public/try/) with invented messages, so the extension can be tried without WhatsApp. */}
          <p className="install-try">
            {tx("landing.installTry", {
              chat: <a href="/try/chat.html">{t("landing.installTryChat")}</a>,
              inbox: <a href="/try/email.html">{t("landing.installTryInbox")}</a>,
            })}
          </p>
        </div>
      </section>

      <section className="install-cta" id="android" aria-labelledby="android-title">
        <div className="sec-head">
          <h2 id="android-title" tabIndex={-1}>
            {t("landing.androidTitle")}
          </h2>
          <p>{t("landing.androidBody")}</p>
        </div>
        <div className="install-acts">
          <Button href={ANDROID_LITE_APK_URL} icon={<DownloadIcon />}>
            {t("landing.androidButton")}
          </Button>
          <p className="install-note">{t("landing.androidNote")}</p>
        </div>
      </section>
    </div>
  );
}
