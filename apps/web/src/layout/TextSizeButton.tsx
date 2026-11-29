import { useSettings } from "../hooks/useSettings";

/**
 * Quick large-text switch (large-text.md §2): "Larger text" / "Normal text", aria-pressed. Same setting as the
 * /privacy toggle. Lives in the top bar's "More" menu and in the phone menu.
 */
export function TextSizeButton({ className }: { className?: string }) {
  const [settings, save] = useSettings();
  const on = settings.largeText;
  return (
    <button
      type="button"
      className={`btn ghost sm text-size-btn${className ? ` ${className}` : ""}`}
      aria-pressed={on}
      onClick={() => save({ largeText: !on })}
    >
      <span aria-hidden="true" className="text-size-aa">
        A<span>A</span>
      </span>
      {on ? "Normal text" : "Larger text"}
    </button>
  );
}
