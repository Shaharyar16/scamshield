import { Link } from "react-router";
import { useT } from "../i18n";

/** The seal mark from the designs (`.mark .seal`). The tick is drawn in stamp red. */
export function Seal() {
  return (
    <span className="seal" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="#C4162A" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    </span>
  );
}

/** Logo + wordmark, linking home. */
export function Mark({ to = "/" }: { to?: string }) {
  const t = useT();
  return (
    <Link to={to} className="mark" aria-label={t("shell.home")}>
      <Seal />
      <span aria-hidden="true">ScamShield</span>
    </Link>
  );
}
