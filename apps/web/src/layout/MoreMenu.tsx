import { useEffect, useId, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router";
import { ChevronIcon } from "../components/Icons";
import type { NavItem } from "../lib/links";
import { TextSizeButton } from "./TextSizeButton";
import { useT } from "../i18n";

/**
 * "More" in the top bar (QA1-P1-10): Under the hood, Spot the scam, Family circle. A disclosure button with
 * a small list of links (not an ARIA menu): Tab moves through the links, Escape or a click outside closes it.
 */
export function MoreMenu({ items }: { items: readonly NavItem[] }) {
  const [open, setOpen] = useState(false);
  const t = useT();
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  const current = items.some((n) => pathname.startsWith(n.to));

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btn.current?.focus();
      }
    };
    const onPointer = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onFocus = (e: FocusEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("focusin", onFocus);
    };
  }, [open]);

  if (items.length === 0) return null;
  return (
    <div className="more" ref={box}>
      <button
        ref={btn}
        type="button"
        className={`more-btn${current ? " on" : ""}`}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
      >
        {t("shell.more")}
        <ChevronIcon width={14} height={14} aria-hidden="true" className="more-chev" />
      </button>
      <ul id={id} className="more-list" hidden={!open}>
        {items.map((n) => (
          <li key={n.to}>
            <NavLink to={n.to} className={({ isActive }) => (isActive ? "on" : undefined)}>
              {t(n.label)}
            </NavLink>
          </li>
        ))}
        <li className="more-sep" aria-hidden="true" />
        <li>
          <TextSizeButton className="more-text" />
        </li>
      </ul>
    </div>
  );
}
