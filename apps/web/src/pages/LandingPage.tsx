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
import { EXAMPLES } from "../lib/examples";
import { ANDROID_APK_URL, EXTENSION_ZIP_URL, REPO_URL } from "../lib/links";
import "./landing.css";

const TRY_EXAMPLES = [
  // Same names as the /check example buttons (QA3-P2-16).
  ...["s01", "s04"].map((id) => {
    const e = EXAMPLES.find((x) => x.id === id)!;
    return { label: e.label, text: e.text };
  }),
  // fixture n09
  { label: "Ordinary message", text: "Meeting moved to 3 PM in room 204. Agenda: sprint review and demo planning." },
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
  if (status === "available")
    return (
      <p className="model-line">
        <SourceTag source="on-device" label="Gemini Nano is ready on this laptop" />
      </p>
    );
  if (status === "downloading")
    return (
      <p className="model-line">
        Gemini Nano is downloading on this laptop. You can still check messages now; numbers and recognised names are masked first.
      </p>
    );
  if (status === "unavailable")
    return <p className="model-line">This browser can&rsquo;t run Gemini Nano. Checks will use the cloud with numbers and recognised names masked.</p>;
  if (status === "downloadable")
    return (
      <p className="model-line">
        Gemini Nano isn&rsquo;t on this laptop yet. Until it is, checks use the cloud with numbers and recognised names masked.
      </p>
    );
  return null;
}

export default function LandingPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [text, setText] = useState("");
  const tryId = useId();

  // Anchor links (#how, #try, #privacy, #install) move focus to the section heading.
  useEffect(() => {
    if (!location.hash) return;
    const el = document.getElementById(location.hash.slice(1));
    el?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  }, [location.hash, location.key]);

  function onTry(e: FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    void startFromLanding(t, navigate);
  }

  return (
    <div className="landing">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <h1 id="hero-title">Know it&rsquo;s a scam before you reply.</h1>
          <p className="lede">
            ScamShield reads your WhatsApp and Gmail messages on your own laptop and warns you about fake prizes, &ldquo;account
            blocked&rdquo; threats and urgent money requests. Your chats stay on your laptop; if a second opinion is needed,
            numbers and the names we recognise are masked first, and you see the text before it goes.
          </p>
          <div className="ctas">
            <Button to="/check">Check a message</Button>
            <Button to="/#install" variant="ghost" icon={<ChromeIcon />}>
              Get the Chrome extension
            </Button>
          </div>
          <p className="fine">Free. No account needed to start.</p>
          <p className="judges-link">
            <Link to="/judges">For judges: a 2‑minute tour</Link>
          </p>
          <ModelLine />
        </div>

        <div className="sheet-wrap">
          <figure className="sheet" aria-label="Example of a scam message ScamShield caught">
            <div className="who">
              <div className="av" aria-hidden="true">
                +92
              </div>
              <div>
                <b>+92 311 0000482</b>
                <span>Not in your contacts</span>
              </div>
            </div>
            <div className="bub-wrap">
              <p className="bub">
                Congratulations! Your number has won Rs 50,000 in the BISP lucky draw. Send your CNIC number and the 6‑digit
                code we just sent you before 6 PM today to claim it.
              </p>
              <Stamp variant="scam" label="Fake prize message" rotate={-9} className="sheet-stamp" animate />
            </div>
            <figcaption className="note">
              <p className="note-h">BISP never asks for codes or your CNIC over WhatsApp.</p>
              <p>Don&rsquo;t reply and don&rsquo;t share the code. Anyone with it can take over your accounts.</p>
              <div className="where">
                <LaptopIcon stroke="#1E7A4C" />
                Checked on this laptop. Nothing was sent anywhere.
              </div>
            </figcaption>
          </figure>
          <p className="sheet-caption">Example. Names and numbers are made up.</p>
        </div>
      </section>

      <section className="how" id="how" aria-labelledby="how-title">
        <h2 id="how-title" tabIndex={-1}>
          How each message gets checked
        </h2>
        <ol className="how-steps">
          <li className="step">
            <span className="n" aria-hidden="true">
              1
            </span>
            <h3>A quick check</h3>
            <p>Links, money amounts and pressure words are spotted instantly. Ordinary chats stop here.</p>
          </li>
          <li className="step">
            <span className="n" aria-hidden="true">
              2
            </span>
            <h3>A verdict on your laptop</h3>
            <p>Gemini Nano decides if it&rsquo;s a scam. Free, private, and once it&rsquo;s downloaded it keeps working offline.</p>
            <SourceTag source="on-device" label="On this laptop" />
          </li>
          <li className="step">
            <span className="n" aria-hidden="true">
              3
            </span>
            <h3>A second opinion, only if needed</h3>
            <p>Numbers and the names we recognise are masked first. Then Gemini in the cloud explains what&rsquo;s going on.</p>
            <SourceTag source="cloud" />
          </li>
        </ol>
      </section>

      <section className="try card-sec" id="try" aria-labelledby="try-title">
        <div className="sec-head">
          <h2 id="try-title" tabIndex={-1}>
            Try it with a message you got
          </h2>
          <p>Paste it below. It&rsquo;s checked on this laptop first, and it never goes in a link or a web address.</p>
        </div>
        <form className="try-form" onSubmit={onTry}>
          <label htmlFor={tryId} className="vh">
            The message you got
          </label>
          <textarea
            id={tryId}
            className="msg try-text"
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) onTry(e);
            }}
            placeholder={"Paste the message here, for example: Your parcel is held at customs…"}
            spellCheck={false}
          />
          <div className="try-row">
            <Button type="submit" aria-disabled={!text.trim()}>
              Check this message
            </Button>
            {!text.trim() && <span className="try-hint">Paste a message first</span>}
          </div>
          <div className="try-examples">
            <span>Or try an example:</span>
            {TRY_EXAMPLES.map((ex) => (
              <Button key={ex.label} variant="ghost" size="sm" onClick={() => void startFromLanding(ex.text, navigate)}>
                {ex.label}
              </Button>
            ))}
          </div>
        </form>
      </section>

      <section className="promise" id="privacy" aria-labelledby="promise-title">
        <div className="sec-head">
          <h2 id="promise-title" tabIndex={-1}>
            What stays on your laptop, and what doesn&rsquo;t
          </h2>
        </div>
        <PrivacyColumns headingLevel={3} />
        <p className="promise-link">
          <Link to="/privacy">Read how privacy works</Link>
        </p>
      </section>

      <section className="install-cta" id="install" aria-labelledby="install-title">
        <div className="sec-head">
          <h2 id="install-title" tabIndex={-1}>
            Get the Chrome extension
          </h2>
          <p>
            The extension checks new WhatsApp Web and Gmail messages as they arrive, on this laptop, and puts a warning right
            under any scam. It isn&rsquo;t in the Chrome Web Store yet, so it&rsquo;s installed by hand:
          </p>
        </div>
        <ol className="install-steps">
          <li className="step">
            <span className="n" aria-hidden="true">
              1
            </span>
            <p>Download the ScamShield extension (.zip) and unzip it.</p>
          </li>
          <li className="step">
            <span className="n" aria-hidden="true">
              2
            </span>
            <p>
              Open <code>chrome://extensions</code> and switch on Developer mode.
            </p>
          </li>
          <li className="step">
            <span className="n" aria-hidden="true">
              3
            </span>
            <p>Click Load unpacked and choose the unzipped folder.</p>
          </li>
        </ol>
        <div className="install-acts">
          {EXTENSION_ZIP_URL ? (
            <Button href={EXTENSION_ZIP_URL} icon={<DownloadIcon />}>
              Download the extension
            </Button>
          ) : (
            <>
              <p className="install-soon">The download link is coming soon. See the README on GitHub.</p>
              <Button href={REPO_URL} target="_blank" rel="noreferrer" variant="ghost" icon={<ChromeIcon />}>
                Open on GitHub
                <span className="vh"> (opens in a new tab)</span>
              </Button>
            </>
          )}
          <p className="install-note">Needs Chrome 139 or newer on a laptop or desktop.</p>
          {/* Static practice pages (public/try/) with invented messages, so the extension can be tried without WhatsApp. */}
          <p className="install-try">
            Installed it? <a href="/try/chat.html">Try it on a practice chat</a> or a{" "}
            <a href="/try/email.html">practice inbox</a>, with invented messages.
          </p>
        </div>
      </section>

      <section className="install-cta" id="android" aria-labelledby="android-title">
        <div className="sec-head">
          <h2 id="android-title" tabIndex={-1}>
            Get the Android app
          </h2>
          <p>
            ScamShield for Android warns you about scam text messages, checks messages and screenshots you share to it, and can
            read WhatsApp notifications if you allow it. On phones with Gemini Nano the check runs on the phone. On other phones,
            names and numbers are hidden on the phone first, and Gemini in the cloud is asked only when you say so.
          </p>
        </div>
        <div className="install-acts">
          <Button href={ANDROID_APK_URL} icon={<DownloadIcon />}>
            Get the Android app (APK)
          </Button>
          <p className="install-note">
            Needs Android 8 or newer. It isn&rsquo;t in the Play Store yet: open the file on your phone and allow the install
            when Android asks.
          </p>
        </div>
      </section>
    </div>
  );
}
