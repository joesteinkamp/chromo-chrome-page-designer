import type { ReactNode } from "react";

export interface ToggleOption { value: string; label: string; icon?: ReactNode }
interface Props {
  label: string;
  options: readonly ToggleOption[];
  /** The option in use. Any other value, such as a mixed selection, leaves all of them off */
  value: string | null;
  onChange: (value: string) => void;
}

/**
 * A row of buttons for one CSS value. Unlike SegmentedControl, none has to be
 * on, and pressing the one in use still reports it, so it can be applied again.
 */
export function ToggleGroup({ label, options, value, onChange }: Props) {
  return (
    <div className="ds-toggles" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className="ds-toggles__item" aria-pressed={value === o.value} aria-label={o.icon ? o.label : undefined} title={o.label} onClick={() => onChange(o.value)}>
          {o.icon ?? o.label}
        </button>
      ))}
    </div>
  );
}
