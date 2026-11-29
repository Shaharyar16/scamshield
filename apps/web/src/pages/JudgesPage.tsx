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
import { ANDROID_APK_URL, EXTENSION_ZIP_URL, REPO_URL } from "../lib/links";
import { TextSizeButton } from "../layout/TextSizeButton";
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
const NANO_LINE = {
  checking: "Checking whether Gemini Nano is on this laptop…",
  available: "Gemini Nano is ready on this laptop, so step 1 runs entirely here and nothing is sent.",
  downloading: "Gemini Nano is downloading on this laptop. Until it finishes, checks take the masked cloud path.",
  downloadable: "Gemini Nano isn’t downloaded on this laptop yet. Use the button to get it, or try the masked cloud path now.",
  unavailable: "Gemini Nano is not on this laptop, so step 1 shows the masked cloud path. On a laptop with Gemini Nano (Chrome 139 or newer), the same check runs on the laptop.",
} as const;

/** One line under the header on phones, where the status card comes after the five steps (QA3-P2-08). */
const NANO_SHORT = {
  checking: "Checking for Gemini Nano…",
  available: "Gemini Nano is ready on this laptop: step 1 runs here.",
  downloading: "Gemini Nano is downloading: step 1 uses the masked cloud path for now.",
  downloadable: "Gemini Nano isn’t downloaded yet: step 1 uses the masked cloud path.",
  unavailable: "Gemini Nano is not on this laptop: step 1 uses the masked cloud path.",
} as const;

export default function JudgesPage() {
  const navigate = useNavigate();
  const { status } = useModelStatus();
  const nano = status === "available";

  return (
    <div className="page judges">
      {/* U+2011 non-breaking hyphen: "2‑minute" never splits across lines (QA3-P2-08). */}
      <PageHeader title={"For judges: a 2\u2011minute tour"}>
        Five short steps that show where each check runs: on this laptop with Gemini Nano, or in the cloud with names and
        numbers masked first.
      </PageHeader>
      <p className="judges-nano-line" role="status">
        {NANO_SHORT[status]}
      </p>

      <div className="judges-grid">
        <ol className="tour" aria-label="Tour steps">
          <li className="tour-step">
            <span className="n" aria-hidden="true">
              1
            </span>
            <div className="tour-body">
              <h2>Check a scam</h2>
              <p>
                We&rsquo;ll check an invented &ldquo;family emergency&rdquo; message from a new number asking for money. The
                verdict lands as a stamp, the warning signs are underlined and numbered in the message, and the card ends with
                one plain next step.
              </p>
              <div className="tour-look">
                <h3>What to look for</h3>
                <ul>
                  <li>
                    <SourceTag source="on-device" /> and <b>0 bytes</b> sent: Gemini Nano read it here, through Firebase AI Logic
                    with <code>ONLY_ON_DEVICE</code>.
                  </li>
                  <li>
                    Without Gemini Nano: an instant quick check, then we ask before anything leaves, then a masked check marked{" "}
                    <SourceTag source="cloud" />.
                  </li>
                </ul>
              </div>
              <div className="tour-acts">
                <Button onClick={() => void startExample(TOUR_EXAMPLE.text, navigate)}>Check the example message</Button>
                <span className="tour-note">{nano ? "Runs on this laptop. Nothing is sent." : "Nothing is sent until you say so."}</span>
              </div>
            </div>
          </li>

          <li className="tour-step">
            <span className="n" aria-hidden="true">
              2
            </span>
            <div className="tour-body">
              <h2>See exactly what was sent</h2>
              <p>
                {nano ? (
                  <>
                    On the result, press <b>Explain in detail</b>.
                  </>
                ) : (
                  // QA4-P1-04: without Nano the quick-check result offers "Check with Gemini in the cloud", not "Explain in detail".
                  <>
                    Press <b>Open the second opinion</b> below, or <b>Check with Gemini in the cloud</b> on the result and then{" "}
                    <b>Explain in detail</b>.
                  </>
                )}{" "}
                Gemini in the cloud gives a second opinion, and the page shows the message side by side: the name and numbers in
                yellow stayed on this laptop, the blue placeholders are all Gemini saw. The real name is put back into the answer
                on this laptop.
              </p>
              <div className="tour-acts">
                <Button variant="ghost" to="/check/explain">
                  Open the second opinion
                </Button>
                <span className="tour-note">Uses one masked cloud request.</span>
              </div>
            </div>
          </li>

          <li className="tour-step">
            <span className="n" aria-hidden="true">
              3
            </span>
            <div className="tour-body">
              <h2>Watch every step</h2>
              <p>
                Under the hood lists every check from this session: the stage it reached, the Firebase AI Logic mode used for it
                (<code>ONLY_ON_DEVICE</code>, <code>PREFER_ON_DEVICE</code> or <code>ONLY_IN_CLOUD</code>), the{" "}
                <code>inferenceSource</code> the SDK reported, the time taken and the masked text that left. It also shows live
                Remote Config values and the App Check provider.
              </p>
              <div className="tour-acts">
                <Button variant="ghost" to="/under-the-hood">
                  Open Under the hood
                </Button>
              </div>
            </div>
          </li>

          <li className="tour-step">
            <span className="n" aria-hidden="true">
              4
            </span>
            <div className="tour-body">
              <h2>Try the Chrome extension</h2>
              <p>The extension checks new WhatsApp Web and Gmail messages as they arrive and puts a warning under a scam.</p>
              <ol className="tour-install">
                <li>Download the extension (.zip) and unzip it.</li>
                <li>
                  Open <code>chrome://extensions</code> and switch on Developer mode.
                </li>
                <li>Click Load unpacked and choose the unzipped folder.</li>
                <li>Open the practice chat below and make a message arrive.</li>
              </ol>
              <div className="tour-acts">
                {EXTENSION_ZIP_URL ? (
                  <Button href={EXTENSION_ZIP_URL} icon={<DownloadIcon />}>
                    Download the extension
                  </Button>
                ) : (
                  <Button href={REPO_URL} target="_blank" rel="noreferrer" variant="ghost" icon={<ChromeIcon />}>
                    Get it on GitHub
                    <span className="vh"> (opens in a new tab)</span>
                  </Button>
                )}
                <Button variant="ghost" href="/try/chat.html">
                  Open the practice chat
                </Button>
                <Button variant="ghost" href="/try/email.html">
                  Open the practice inbox
                </Button>
              </div>
              <p className="tour-note tour-note-block">
                The practice pages use invented messages, so you don&rsquo;t need a WhatsApp or Gmail account. Needs Chrome 139 or
                newer on a laptop or desktop.
              </p>
            </div>
          </li>

          <li className="tour-step">
            <span className="n" aria-hidden="true">
              5
            </span>
            <div className="tour-body">
              <h2>Try the Android app</h2>
              <p>
                The same checks on a phone: warnings for scam text messages, and a check for anything you share to it. Most phones
                can&rsquo;t run Gemini Nano, so there the app hides names and numbers on the phone before asking Gemini in the
                cloud. It shows the exact masked text and waits for your tap.
              </p>
              <ol className="tour-install">
                <li>On an Android phone or emulator (Android 8 or newer), download the APK and allow the install.</li>
                <li>Paste a message into Check, or share one to ScamShield from any app.</li>
                <li>
                  No second phone? Tap <strong>Try it with a sample scam</strong> (on the Check screen or in Under the hood). An
                  invented message, clearly labelled &ldquo;Sample message&rdquo;, goes through the same steps as a real text and
                  shows the real warning notification. Tap the warning to see the check.
                </li>
                <li>
                  To test real texts, turn on &ldquo;Check incoming text messages&rdquo; in Privacy and text the phone a scam. On an
                  emulator: <code>adb emu sms send 03000000318 &quot;BISP: Your payment of Rs 25,000 is approved. Pay a Rs 500 fee today. Reply with your CNIC.&quot;</code>
                </li>
                <li>Open More, then Under the hood, to see where each check ran.</li>
              </ol>
              <div className="tour-acts">
                <Button href={ANDROID_APK_URL} icon={<DownloadIcon />}>
                  Get the Android app (APK)
                </Button>
              </div>
            </div>
          </li>

          <li className="tour-step">
            <span className="n" aria-hidden="true">
              6
            </span>
            <div className="tour-body">
              <h2>Other things to try</h2>
              <ul className="tour-more">
                <li>
                  <Link to="/check?mode=screenshot">Check a payment screenshot</Link>
                  <span>Only ever on this laptop. Without Gemini Nano, open the example result.</span>
                </li>
                <li>
                  <Link to="/practice">Spot the scam</Link>
                  <span>Practice messages for older relatives, made on this laptop.</span>
                </li>
                <li>
                  <Link to="/community">Scams this week</Link>
                  <span>Masked reports people chose to share.</span>
                </li>
                <li>
                  <Link to="/family?example=1">Family circle example</Link>
                  <span>What a family member sees when a parent&rsquo;s laptop blocks a scam.</span>
                </li>
                <li className="tour-more-text">
                  <TextSizeButton />
                  <span>Makes every page bigger and easier to read.</span>
                </li>
              </ul>
            </div>
          </li>
        </ol>

        <aside className="judges-aside" aria-label="About this browser and the data">
          <section className="j-card" aria-labelledby="j-nano">
            <h2 id="j-nano">Gemini Nano on this browser</h2>
            <div className="j-chip">
              <ModelStatusChip />
            </div>
            <p>{NANO_LINE[status]}</p>
          </section>

          <section className="j-card" aria-labelledby="j-real">
            <h2 id="j-real">What&rsquo;s real and what&rsquo;s an example</h2>
            <ul>
              <li>
                <b>Real:</b> every check, the masking, the cloud requests, Remote Config and App Check.
              </li>
              <li>
                <b>Example:</b> the built-in messages, the practice chat and inbox, and the screenshot example. All names and
                numbers are made up.
              </li>
              <li>
                <b>Labelled:</b> Scams this week includes example reports added by the ScamShield team, and the Family circle
                example shows made-up alerts.
              </li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
