import { useId, type ReactNode } from "react";

export interface ToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Visible label. Required for accessibility. */
  label: ReactNode;
  /** Optional second line, like the design's grey explanation. */
  description?: ReactNode;
  disabled?: boolean;
  /** Hide the text and only render the switch (label still used as aria-label when it's a string). */
  bare?: boolean;
}

/** Accessible on/off switch (`role="switch"`), styled as the design's `.toggle`. Laid out like `.opt` in 08-privacy.html. */
export function Toggle({ checked, onChange, label, description, disabled, bare }: ToggleProps) {
  const id = useId();
  const sw = (
    <button
      type="button"
      id={`${id}-s`}
      role="switch"
      aria-checked={checked}
      aria-labelledby={bare ? undefined : `${id}-l`}
      aria-label={bare && typeof label === "string" ? label : undefined}
      aria-describedby={description && !bare ? `${id}-d` : undefined}
      disabled={disabled}
      className={`toggle${checked ? " on" : ""}`}
      onClick={() => onChange(!checked)}
    />
  );
  if (bare) return sw;
  return (
    <div className="opt">
      <label htmlFor={`${id}-s`}>
        <b id={`${id}-l`}>{label}</b>
        {description && <span id={`${id}-d`}>{description}</span>}
      </label>
      {sw}
    </div>
  );
}
