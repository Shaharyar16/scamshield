import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router";
import { Button } from "../components/Button";
import { Mark } from "../components/Brand";
import { ChromeIcon, CloseIcon, MenuIcon } from "../components/Icons";
import { ModelStatusChip } from "../components/ModelStatusChip";
import { INSTALL_PATH, MAIN_NAV, MORE_NAV } from "../lib/links";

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
    const onResize = () => window.innerWidth > 1140 && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  return (
    <header className="site-head">
      <div className="bar">
        <Mark />
        <nav className="nav" aria-label="Main">
          {MAIN_NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={navClass}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="end">
          <ModelStatusChip />
          <Button to={INSTALL_PATH} variant="ghost" size="sm" className="install" icon={<ChromeIcon />}>
            Install the extension
          </Button>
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
            {[...MAIN_NAV, ...MORE_NAV].map((n) => (
              <li key={n.to}>
                <NavLink to={n.to} end={n.end} className={navClass}>
                  {n.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="sheet-status">
          <span className="lbl">On-device model</span>
          <ModelStatusChip />
        </div>
        <Button to={INSTALL_PATH} variant="ghost" className="install-full" icon={<ChromeIcon />}>
          Install the extension
        </Button>
      </div>
    </header>
  );
}
