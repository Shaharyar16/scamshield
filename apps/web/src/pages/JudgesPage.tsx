// /judges: a calm, 2-minute guided tour for hackathon judges. It makes the hybrid inference visible:
// a check on this laptop (or the masked cloud path), exactly what was sent, every step, and the extension.
// Same design system as the other inner pages (PageHeader, white cards, numbered circles, source tags).
import { Link, useNavigate } from "react-router";
import { Button } from "../components/Button";
import { ChromeIcon, DownloadIcon } from "../components/Icons";
import { ModelStatusChip } from "../components/ModelStatusChip";
import { PageHeader } from "../components/PageHeader";
import { SourceTag } from "../components/SourceTag";
import { useModelStatus } from "../hooks/useModelStatus";
import { EXAMPLES } from "../lib/examples";
import { ANDROID_LITE_APK_URL, EXTENSION_ZIP_URL, REPO_URL } from "../lib/links";
import { TextSizeButton } from "../layout/TextSizeButton";
import { useI18n } from "../i18n";
import "./judges.css";

/**
 * The "family emergency" example (fixture s04, all invented): a name, a phone number and an account number to mask,
 * so step 2 shows the yellow / blue side by side (QA3-P1-02), plus "new number", money and "don't call" flags.
 */
const TOUR_EXAMPLE = EXAMPLES.find((e) => e.id === "s04")!;

/** Same as the landing try box: hand the text to the shared check session, then open /check. */
async function startExample(text: string, go: (path: string) => void) {
  await import("../hooks/useCheckSession"); // wires the real adapters
  const { startCheck } = await import("../lib/checkSession");
  void startCheck(text);
  go("/check");
}

// Same words as the chip above it ("Gemini Nano not on this laptop", "ready", …), so the two agree (QA3-P2-08).
// Keys: judges.nano.<status> (long, status card) and judges.short.<status> (one line under the header on phones).

/** Firebase AI Logic names and code: always left to right. */
const C = ({ children, wrap }: { children: string; wrap?: boolean }) => (
  <code dir="ltr" className={wrap ? "wrap" : undefined}>
    {children}
  </code>
);

export default function JudgesPage() {
  const navigate = useNavigate();
  const { status } = useModelStatus();
  const nano = status === "available";
  const { t, tx } = useI18n();

  return (
    <div className="page judges">
      {/* U+2011 non-breaking hyphen: "2‑minute" never splits across lines (QA3-P2-08). */}
      <PageHeader title={t("judges.title")}>{t("judges.sub")}</PageHeader>
      <p className="judges-nano-line" role="status">
        {t(`judges.short.${status}`)}
      </p>

      <div className="judges-grid">
        <ol className="tour" aria-label={t("judges.stepsAria")}>
          <li className="tour-step">
            <span className="n" aria-hidden="true">
              1
            </span>
            <div className="tour-body">
              <h2>{t("judges.s1Title")}</h2>
              <p>{t("judges.s1Body")}</p>
              <div className="tour-look">
                <h3>{t("judges.lookFor")}</h3>
                <ul>
                  <li>
                    {tx("judges.s1Look1", {
                      tag: <SourceTag source="on-device" />,
                      bytes: <b>{t("judges.s1Bytes")}</b>,
                      mode: <C>ONLY_ON_DEVICE</C>,
                    })}
                  </li>
                  <li>{tx("judges.s1Look2", { tag: <SourceTag source="cloud" /> })}</li>
                </ul>
              </div>
              <div className="tour-acts">
                <Button onClick={() => void startExample(TOUR_EXAMPLE.text, navigate)}>{t("judges.s1Button")}</Button>
                <span className="tour-note">{nano ? t("judges.s1NoteNano") : t("judges.s1NoteCloud")}</span>
              </div>
            </div>
          </li>

          <li className="tour-step">
            <span className="n" aria-hidden="true">
              2
            </span>
            <div className="tour-body">
              <h2>{t("judges.s2Title")}</h2>
              <p>
                {nano
                  ? tx("judges.s2Nano", { explain: <b>{t("result.explain")}</b> })
                  : // QA4-P1-04: without Nano the quick-check result offers "Check with Gemini in the cloud", not "Explain in detail".
                    tx("judges.s2Cloud", {
                      open: <b>{t("judges.s2Open")}</b>,
                      askCloud: <b>{t("judges.s2AskCloud")}</b>,
                      explain: <b>{t("result.explain")}</b>,
                    })}{" "}
                {t("judges.s2Body")}
              </p>
              <div className="tour-acts">
                <Button variant="ghost" to="/check/explain">
                  {t("judges.s2Open")}
                </Button>
                <span className="tour-note">{t("judges.s2Note")}</span>
              </div>
            </div>
          </li>

          <li className="tour-step">
            <span className="n" aria-hidden="true">
              3
            </span>
            <div className="tour-body">
              <h2>{t("judges.s3Title")}</h2>
              <p>
                {tx("judges.s3Body", {
                  m1: <C>ONLY_ON_DEVICE</C>,
                  m2: <C>PREFER_ON_DEVICE</C>,
                  m3: <C>ONLY_IN_CLOUD</C>,
                  src: <C>inferenceSource</C>,
                })}
              </p>
              <div className="tour-acts">
                <Button variant="ghost" to="/under-the-hood">
                  {t("judges.s3Button")}
                </Button>
              </div>
            </div>
          </li>

          <li className="tour-step">
            <span className="n" aria-hidden="true">
              4
            </span>
            <div className="tour-body">
              <h2>{t("judges.s4Title")}</h2>
              <p>{t("judges.s4Body")}</p>
              <ol className="tour-install">
                <li>{t("judges.s4i1")}</li>
                <li>{tx("landing.install2", { code: <C>chrome://extensions</C> })}</li>
                <li>{t("landing.install3")}</li>
                <li>{t("judges.s4i4")}</li>
              </ol>
              <div className="tour-acts">
                {EXTENSION_ZIP_URL ? (
                  <Button href={EXTENSION_ZIP_URL} className="ur-tall" icon={<DownloadIcon />}>
                    {t("landing.download")}
                  </Button>
                ) : (
                  <Button href={REPO_URL} target="_blank" rel="noreferrer" variant="ghost" icon={<ChromeIcon />}>
                    {t("judges.s4Github")}
                    <span className="vh">{t("shell.opensNewTab")}</span>
                  </Button>
                )}
                <Button variant="ghost" href="/try/chat.html">
                  {t("judges.s4Chat")}
                </Button>
                <Button variant="ghost" href="/try/email.html">
                  {t("judges.s4Inbox")}
                </Button>
              </div>
              <p className="tour-note tour-note-block">{t("judges.s4Note")}</p>
            </div>
          </li>

          <li className="tour-step">
            <span className="n" aria-hidden="true">
              5
            </span>
            <div className="tour-body">
              <h2>{t("judges.s5Title")}</h2>
              <p>{t("judges.s5Body")}</p>
              <ol className="tour-install">
                <li>{t("judges.s5i1")}</li>
                <li>{t("judges.s5i2")}</li>
                <li>{tx("judges.s5i3", { sample: <strong dir="ltr">{t("judges.s5Sample")}</strong> })}</li>
                <li>
                  {tx("judges.s5i4", {
                    cmd: <C wrap>adb emu sms send 03000000318 "BISP: Your payment of Rs 25,000 is approved. Pay a Rs 500 fee today. Reply with your CNIC."</C>,
                  })}
                </li>
                <li>{t("judges.s5i5")}</li>
              </ol>
              <div className="tour-acts">
                <Button href={ANDROID_LITE_APK_URL} icon={<DownloadIcon />}>
                  {t("landing.androidButton")}
                </Button>
              </div>
            </div>
          </li>

          <li className="tour-step">
            <span className="n" aria-hidden="true">
              6
            </span>
            <div className="tour-body">
              <h2>{t("judges.s6Title")}</h2>
              <ul className="tour-more">
                <li>
                  <Link to="/check?mode=screenshot">{t("judges.s6Shot")}</Link>
                  <span>{t("judges.s6ShotNote")}</span>
                </li>
                <li>
                  <Link to="/practice">{t("nav.practice")}</Link>
                  <span>{t("judges.s6PracticeNote")}</span>
                </li>
                <li>
                  <Link to="/community">{t("nav.community")}</Link>
                  <span>{t("judges.s6CommunityNote")}</span>
                </li>
                <li>
                  <Link to="/family?example=1">{t("judges.s6Family")}</Link>
                  <span>{t("judges.s6FamilyNote")}</span>
                </li>
                <li className="tour-more-text">
                  <TextSizeButton />
                  <span>{t("judges.s6TextNote")}</span>
                </li>
              </ul>
            </div>
          </li>
        </ol>

        <aside className="judges-aside" aria-label={t("judges.asideAria")}>
          <section className="j-card" aria-labelledby="j-nano">
            <h2 id="j-nano">{t("judges.nanoCard")}</h2>
            <div className="j-chip">
              <ModelStatusChip />
            </div>
            <p>{t(`judges.nano.${status}`)}</p>
          </section>

          <section className="j-card" aria-labelledby="j-real">
            <h2 id="j-real">{t("judges.realCard")}</h2>
            <ul>
              <li>
                <b>{t("judges.real")}</b> {t("judges.realBody")}
              </li>
              <li>
                <b>{t("judges.example")}</b> {t("judges.exampleBody")}
              </li>
              <li>
                <b>{t("judges.labelled")}</b> {t("judges.labelledBody")}
              </li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
