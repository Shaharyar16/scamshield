import { CloudIcon, LaptopIcon, NeverIcon } from "./Icons";
import "./privacy-columns.css";
import { useT } from "../i18n";

/**
 * "Stays / Sent only when needed / Never sent" columns from docs/design/08-privacy.html.
 * Copy follows the design with two honesty fixes (see docs/features/privacy-settings.md Status):
 * checks made while Gemini Nano isn't ready are listed as "sent, masked", and the footnote admits that
 * an unusual name can be missed by the on-device name finder.
 */
export function PrivacyColumns({ headingLevel = 2 }: { headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? "h2" : "h3";
  const t = useT();
  return (
    <>
      <div className="pcols">
        <section className="pcol stay" aria-labelledby="pcol-stay">
          <H id="pcol-stay">
            <LaptopIcon />
            {t("pcol.stayTitle")}
          </H>
          <p className="l">{t("pcol.stayLead")}</p>
          <ul>
            <li>{t("pcol.stay1")}</li>
            <li>{t("pcol.stay2")}</li>
            <li>{t("pcol.stay3")}</li>
            <li>{t("pcol.stay4")}</li>
          </ul>
        </section>
        <section className="pcol ask" aria-labelledby="pcol-ask">
          <H id="pcol-ask">
            <CloudIcon />
            {t("pcol.askTitle")}
          </H>
          <p className="l">{t("pcol.askLead")}</p>
          <ul>
            <li>{t("pcol.ask1")}</li>
            <li>{t("pcol.ask2")}</li>
            <li>{t("pcol.ask3")}</li>
            <li>{t("pcol.ask4")}</li>
          </ul>
        </section>
        <section className="pcol never" aria-labelledby="pcol-never">
          <H id="pcol-never">
            <NeverIcon />
            {t("pcol.neverTitle")}
          </H>
          <p className="l">{t("pcol.neverLead")}</p>
          <ul>
            <li>{t("pcol.never1")}</li>
            <li>{t("pcol.never2")}</li>
            <li>{t("pcol.never3")}</li>
            <li>{t("pcol.never4")}</li>
          </ul>
        </section>
      </div>
      <p className="pcols-note">{t("pcol.note")}</p>
    </>
  );
}
