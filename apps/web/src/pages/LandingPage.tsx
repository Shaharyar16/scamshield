import { Button } from "../components/Button";
import { ChromeIcon, LaptopIcon } from "../components/Icons";
import { SourceTag } from "../components/SourceTag";
import { Stamp } from "../components/Stamp";
import { REPO_URL } from "../lib/links";
import "./landing.css";

// Landing page from docs/design/01-landing.html. Phase 2 adds the live "try it" box.
// The example message is invented test data (0000 number block).
export default function LandingPage() {
  return (
    <div className="landing">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <h1 id="hero-title">Know it&rsquo;s a scam before you reply.</h1>
          <p className="lede">
            ScamShield reads your WhatsApp and Gmail messages on your own laptop and warns you about fake prizes,
            &ldquo;account blocked&rdquo; threats and urgent money requests. Your chats never leave your device.
          </p>
          <div className="ctas">
            <Button to="/check">Check a message</Button>
            <Button to="/#install" variant="ghost" icon={<ChromeIcon />}>
              Add to Chrome, it&rsquo;s free
            </Button>
          </div>
          <p className="fine">Works offline. No account needed to start.</p>
        </div>

        <figure className="sheet" aria-label="Example: a fake prize message, stamped as a scam">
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
              Congratulations! Your number has won Rs 50,000 in the BISP lucky draw. Send your CNIC number and the
              6-digit code we just sent you before 6 PM today to claim it.
            </p>
            <Stamp variant="scam" label="Fake prize message" rotate={-9} className="sheet-stamp" />
          </div>
          <figcaption className="note">
            <h3>BISP never asks for codes or your CNIC over WhatsApp.</h3>
            <p>Don&rsquo;t reply and don&rsquo;t share the code. Anyone with it can take over your accounts.</p>
            <div className="where">
              <LaptopIcon stroke="#1E7A4C" />
              Checked on this laptop in 0.3 seconds. Nothing was sent anywhere.
            </div>
          </figcaption>
        </figure>
      </section>

      <section className="how" aria-labelledby="how-title">
        <h2 id="how-title">How each message gets checked</h2>
        <ol className="how-steps">
          <li className="step">
            <span className="n" aria-hidden="true">
              1
            </span>
            <h3>A quick look</h3>
            <p>Links, money amounts and pressure words are spotted instantly. Ordinary chats stop here.</p>
          </li>
          <li className="step">
            <span className="n" aria-hidden="true">
              2
            </span>
            <h3>A verdict on your laptop</h3>
            <p>Gemini Nano decides if it&rsquo;s a scam. Free, private, and it keeps working offline.</p>
            <SourceTag source="on-device" label="On this laptop" />
          </li>
          <li className="step">
            <span className="n" aria-hidden="true">
              3
            </span>
            <h3>A second opinion, only if needed</h3>
            <p>Names and numbers are masked first. Then Gemini in the cloud explains what&rsquo;s going on.</p>
            <SourceTag source="cloud" />
          </li>
        </ol>
      </section>

      <section className="install-cta" id="install" aria-labelledby="install-title">
        <div>
          <h2 id="install-title">Get the Chrome extension</h2>
          <p>
            The extension checks new WhatsApp Web and Gmail messages as they arrive, on this laptop, and puts a warning
            right under any scam. Download it from the project&rsquo;s GitHub page and load it in Chrome. The steps are
            on that page.
          </p>
        </div>
        <Button href={REPO_URL} target="_blank" rel="noreferrer" variant="ghost" icon={<ChromeIcon />}>
          Open the GitHub page
          <span className="vh"> (opens in a new tab)</span>
        </Button>
      </section>
    </div>
  );
}
