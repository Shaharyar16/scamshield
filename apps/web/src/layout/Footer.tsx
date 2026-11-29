import { Link } from "react-router";
import { Mark } from "../components/Brand";
import { REPO_URL } from "../lib/links";
import { useNav } from "../hooks/useNav";
import { useT } from "../i18n";

export function Footer() {
  const nav = useNav();
  const t = useT();
  return (
    <footer className="site-foot">
      <div className="in">
        <div>
          <Mark />
          <p>{t("shell.footer1")}</p>
          <p>{t("shell.footer2")}</p>
        </div>
        <nav aria-label={t("shell.navMore")}>
          <ul>
            {[...nav.main, ...nav.more].map((n) => (
              <li key={n.to}>
                <Link to={n.to}>{t(n.label)}</Link>
              </li>
            ))}
            <li>
              <a href={REPO_URL} target="_blank" rel="noreferrer">
                {t("shell.viewCode")}
                <span className="vh">{t("shell.opensNewTab")}</span>
              </a>
            </li>
          </ul>
        </nav>
      </div>
    </footer>
  );
}
