import { MIXED_VALUE } from "../../shared/constants";
import { Selector } from "../../ds";

interface SelectDropdownProps {
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (v: string) => void;
  label: string;
  isLabelHidden?: boolean;
}

/** Selector for one property. Shows "Mixed" when the selected elements disagree. */
export function SelectDropdown({ value, options, onChange, label, isLabelHidden }: SelectDropdownProps) {
  const isMixed = value === MIXED_VALUE;
  const known = isMixed || options.some((o) => o.value === value);
  return (
    <div className="pd-select">
      <Selector
        size="sm" width="100%" label={label} isLabelHidden={isLabelHidden}
        options={known ? options : [{ value, label: value }, ...options]}
        value={isMixed ? "" : value} placeholder={isMixed ? "Mixed" : undefined}
        onChange={onChange}
      />
    </div>
  );
}
