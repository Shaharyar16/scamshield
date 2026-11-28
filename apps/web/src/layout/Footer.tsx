import { Link } from "react-router";
import { Mark } from "../components/Brand";
import { MAIN_NAV, MORE_NAV, REPO_URL } from "../lib/links";

export function Footer() {
  return (
    <footer className="site-foot">
      <div className="in">
        <div>
          <Mark />
          <p>
            Checks messages for scams with Gemini Nano on your own laptop. Only masked text is ever sent to Gemini in the
            cloud, and only when a second opinion is needed.
          </p>
        </div>
        <nav aria-label="More pages">
          <ul>
            {[...MAIN_NAV, ...MORE_NAV].map((n) => (
              <li key={n.to}>
                <Link to={n.to}>{n.label}</Link>
              </li>
            ))}
            <li>
              <a href={REPO_URL} target="_blank" rel="noreferrer">
                Source code
                <span className="vh"> (opens in a new tab)</span>
              </a>
            </li>
          </ul>
        </nav>
      </div>
    </footer>
  );
}
