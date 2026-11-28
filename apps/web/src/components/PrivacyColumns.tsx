import { CloudIcon, LaptopIcon, NeverIcon } from "./Icons";
import "./privacy-columns.css";

/**
 * "Stays / Sent only when needed / Never sent" columns from docs/design/08-privacy.html.
 * Copy follows the design with two honesty fixes (see docs/features/privacy-settings.md Status):
 * checks made while Gemini Nano isn't ready are listed as "sent, masked", and the footnote admits that
 * an unusual name can be missed by the on-device name finder.
 */
export function PrivacyColumns({ headingLevel = 2 }: { headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? "h2" : "h3";
  return (
    <>
      <div className="pcols">
        <section className="pcol stay" aria-labelledby="pcol-stay">
          <H id="pcol-stay">
            <LaptopIcon />
            Stays on your laptop
          </H>
          <p className="l">Checked by Gemini Nano, on this device</p>
          <ul>
            <li>Every message ScamShield reads in WhatsApp Web and Gmail</li>
            <li>Screenshots you check</li>
            <li>Your history of verdicts</li>
            <li>The real names and numbers behind every placeholder</li>
          </ul>
        </section>
        <section className="pcol ask" aria-labelledby="pcol-ask">
          <H id="pcol-ask">
            <CloudIcon />
            Sent only when needed
          </H>
          <p className="l">Always masked first</p>
          <ul>
            <li>A message you ask to have explained</li>
            <li>A message the laptop wasn&rsquo;t sure about</li>
            <li>Messages checked while Gemini Nano isn&rsquo;t ready on this laptop</li>
            <li>Scam reports you choose to share</li>
          </ul>
        </section>
        <section className="pcol never" aria-labelledby="pcol-never">
          <H id="pcol-never">
            <NeverIcon />
            Never sent
          </H>
          <p className="l">Removed before anything leaves</p>
          <ul>
            <li>Names</li>
            <li>Phone numbers and CNICs</li>
            <li>Bank, wallet and card numbers</li>
            <li>Your contact list or whole chats</li>
          </ul>
        </section>
      </div>
      <p className="pcols-note">
        Names are found on this laptop, by rules and by Gemini Nano. An unusual name can be missed, so before anything is sent
        ScamShield shows you exactly what Gemini will see.
      </p>
    </>
  );
}
