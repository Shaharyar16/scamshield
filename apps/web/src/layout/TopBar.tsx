import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { Button } from "../components/Button";
import { Mark } from "../components/Brand";
import { ChromeIcon, CloseIcon, MenuIcon } from "../components/Icons";
import { ModelStatusChip } from "../components/ModelStatusChip";
import { INSTALL_PATH } from "../lib/links";
import { useNav } from "../hooks/useNav";
import { useI18n } from "../i18n";
import { LanguageSwitch } from "./LanguageSwitch";
import { MoreMenu } from "./MoreMenu";
import { TextSizeButton } from "./TextSizeButton";

const navClass = ({ isActive }: { isActive: boolean }) => (isActive ? "on" : undefined);

/** Top bar from the designs (`.bar`): seal mark, nav with active state, model status chip, install button. */
export function TopBar() {
  const [open, setOpen] = useState(false);
  const { t } = useI18n();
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
        <nav className="nav" aria-label={t("shell.navMain")}>
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={navClass}>
              {t(n.label)}
            </NavLink>
          ))}
          <MoreMenu items={navs.more} />
        </nav>
        <div className="end">
          {landing ? (
            <>
              <Link to="/check" className="end-link install">
                {t("nav.check")}
              </Link>
              <Button to={INSTALL_PATH} size="sm" className="install ur-tall">
                {t("shell.getExtension")}
              </Button>
            </>
          ) : (
            <>
              <ModelStatusChip />
              <Button to={INSTALL_PATH} variant="ghost" size="sm" className="install ur-tall" icon={<ChromeIcon />}>
                {t("shell.getExtension")}
              </Button>
            </>
          )}
          <LanguageSwitch className="bar-lang" />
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
            {open ? t("shell.close") : t("shell.menu")}
          </Button>
        </div>
      </div>
      <div id="site-menu" className="sheet-menu" ref={sheet} hidden={!open}>
        <nav aria-label={t("shell.navMain")}>
          <ul>
            {(landing ? [...navs.landing, { to: "/check", label: "nav.check" as const }, ...navs.more] : [...navs.main, ...navs.more]).map((n) => (
              <li key={n.to}>
                <NavLink to={n.to} end={"end" in n ? n.end : undefined} className={navClass}>
                  {t(n.label)}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="sheet-status">
          <span className="lbl">{t("shell.language")}</span>
          <LanguageSwitch />
        </div>
        <div className="sheet-status">
          <TextSizeButton />
        </div>
        {!landing && (
          <div className="sheet-status">
            <span className="lbl">{t("shell.onDeviceModel")}</span>
            <ModelStatusChip />
          </div>
        )}
        <Button to={INSTALL_PATH} variant={landing ? "primary" : "ghost"} className="install-full ur-tall" icon={<ChromeIcon />}>
          {t("shell.getExtension")}
        </Button>
      </div>
    </header>
  );
}
