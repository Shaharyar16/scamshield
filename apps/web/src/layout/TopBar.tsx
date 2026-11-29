import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { Button } from "../components/Button";
import { Mark } from "../components/Brand";
import { ChromeIcon, CloseIcon, MenuIcon } from "../components/Icons";
import { ModelStatusChip } from "../components/ModelStatusChip";
import { INSTALL_PATH } from "../lib/links";
import { useNav } from "../hooks/useNav";
import { MoreMenu } from "./MoreMenu";
import { TextSizeButton } from "./TextSizeButton";

const navClass = ({ isActive }: { isActive: boolean }) => (isActive ? "on" : undefined);

/** Top bar from the designs (`.bar`): seal mark, nav with active state, model status chip, install button. */
export function TopBar() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const menuBtn = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);

  // Close the menu whenever the route changes.
  useEffect(() => setOpen(false), [location.pathname, location.hash]);

  useEffect(() => {
    if (!open) return;
    sheet.current?.querySelector<HTMLElement>("a,button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        menuBtn.current?.focus();
      }
    };
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!sheet.current?.contains(t) && !menuBtn.current?.contains(t)) setOpen(false);
    };
    const onResize = () => window.innerWidth > (document.documentElement.dataset.text === "large" ? 1560 : 1240) && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  // The landing page has its own nav (docs/design/01-landing.html) and no model chip.
  const landing = location.pathname === "/";
  const navs = useNav();
  const nav = landing ? navs.landing : navs.main;

  return (
    <header className="site-head">
      <div className="bar">
        <Mark />
        <nav className="nav" aria-label="Main">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={navClass}>
              {n.label}
            </NavLink>
          ))}
          <MoreMenu items={navs.more} />
        </nav>
        <div className="end">
          {landing ? (
            <>
              <Link to="/check" className="end-link install">
                Check a message
              </Link>
              <Button to={INSTALL_PATH} size="sm" className="install">
                Get the extension
              </Button>
            </>
          ) : (
            <>
              <ModelStatusChip />
              <Button to={INSTALL_PATH} variant="ghost" size="sm" className="install" icon={<ChromeIcon />}>
                Install the extension
              </Button>
            </>
          )}
          <Button
            ref={menuBtn}
            variant="ghost"
            size="sm"
            className="menu-btn"
            aria-expanded={open}
            aria-controls="site-menu"
            icon={open ? <CloseIcon /> : <MenuIcon />}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? "Close" : "Menu"}
          </Button>
        </div>
      </div>
      <div id="site-menu" className="sheet-menu" ref={sheet} hidden={!open}>
        <nav aria-label="Main">
          <ul>
            {(landing ? [...navs.landing, { to: "/check", label: "Check a message" }, ...navs.more] : [...navs.main, ...navs.more]).map((n) => (
              <li key={n.to}>
                <NavLink to={n.to} end={n.end} className={navClass}>
                  {n.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="sheet-status">
          <TextSizeButton />
        </div>
        {!landing && (
          <div className="sheet-status">
            <span className="lbl">On-device model</span>
            <ModelStatusChip />
          </div>
        )}
        <Button to={INSTALL_PATH} variant={landing ? "primary" : "ghost"} className="install-full" icon={<ChromeIcon />}>
          {landing ? "Get the extension" : "Install the extension"}
        </Button>
      </div>
    </header>
  );
}
