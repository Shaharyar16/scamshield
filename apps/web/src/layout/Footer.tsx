import { Link } from "react-router";
import { Mark } from "../components/Brand";
import { REPO_URL } from "../lib/links";
import { useNav } from "../hooks/useNav";

export function Footer() {
  const nav = useNav();
  return (
    <footer className="site-foot">
      <div className="in">
        <div>
          <Mark />
          <p>
            Checks messages for scams with Gemini Nano on your own laptop. Only masked text is ever sent to Gemini in the
            cloud, and only when a second opinion is needed.
          </p>
          <p>ScamShield is open source (Apache-2.0). Built with Firebase AI Logic and Gemini Nano.</p>
        </div>
        <nav aria-label="More pages">
          <ul>
            {[...nav.main, ...nav.more].map((n) => (
              <li key={n.to}>
                <Link to={n.to}>{n.label}</Link>
              </li>
            ))}
            <li>
              <a href={REPO_URL} target="_blank" rel="noreferrer">
                View the code on GitHub
                <span className="vh"> (opens in a new tab)</span>
              </a>
            </li>
          </ul>
        </nav>
      </div>
    </footer>
  );
}
