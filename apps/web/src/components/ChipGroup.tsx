import { useId, useRef, type KeyboardEvent } from "react";
import "./chips.css";

export interface ChipOption<T extends string> {
  id: T;
  label: string;
}

export interface ChipGroupProps<T extends string> {
  /** Accessible name of the group ("Show reports from", "Verdict"). */
  label: string;
  /** Show `label` as a small heading above the chips (history). Otherwise it's only for screen readers. */
  showLabel?: boolean;
  options: readonly ChipOption<T>[];
  /** null = nothing chosen yet (the report sheet's "Where you got it"). */
  value: T | null;
  onChange: (id: T) => void;
  className?: string;
}

/**
 * Single-select filter chips (07-community `.chip` / `.chip.on`) as a radio group:
 * one tab stop, arrow keys move and select, Home/End jump. Scrolls sideways inside its own row on phones.
 */
export function ChipGroup<T extends string>({ label, showLabel, options, value, onChange, className }: ChipGroupProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = options.findIndex((o) => o.id === value);
  const current = Math.max(0, selected);
  const labelId = useId();

  function onKey(e: KeyboardEvent<HTMLButtonElement>) {
    const last = options.length - 1;
    let next = -1;
    // Right-to-left (Urdu): the right arrow moves to the previous chip, as the row reads from the right.
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const fwd = rtl ? "ArrowLeft" : "ArrowRight";
    const back = rtl ? "ArrowRight" : "ArrowLeft";
    if (e.key === fwd || e.key === "ArrowDown") next = selected < 0 ? 0 : current === last ? 0 : current + 1;
    else if (e.key === back || e.key === "ArrowUp") next = selected < 0 ? 0 : current === 0 ? last : current - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = last;
    if (next < 0) return;
    e.preventDefault();
    onChange(options[next].id);
    refs.current[next]?.focus();
  }

  return (
    <div className={`chip-group${className ? ` ${className}` : ""}`}>
      {showLabel && (
        <span className="chip-group-label" id={labelId}>
          {label}
        </span>
      )}
      <div
        className="chips"
        role="radiogroup"
        aria-label={showLabel ? undefined : label}
        aria-labelledby={showLabel ? labelId : undefined}
      >
        {options.map((o, i) => {
          const on = o.id === value;
          return (
            <button
              key={o.id}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={i === current ? 0 : -1}
              className={`chip${on ? " on" : ""}`}
              onClick={() => onChange(o.id)}
              onKeyDown={onKey}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
