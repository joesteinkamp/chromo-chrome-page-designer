import { Selector } from "@astryxdesign/core/Selector";

interface Props {
  label: string;
  /** "" means the property is not set. Give it an option to let people go back to that */
  value: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  onChange: (value: string) => void;
  isWide?: boolean;
  isDisabled?: boolean;
}

/** Selector does not accept an empty value for an option. */
const UNSET = "__unset";

/** The Selector version of InlineField. */
export function InlineSelect({ label, value, options, onChange, isWide, isDisabled }: Props) {
  const has = options.some((o) => o.value === value);
  return (
    <div className={`ds-field ds-field--select ${isWide ? "ds-field--wide" : ""}`}>
      <span className="ds-field__label" aria-hidden="true">{label}</span>
      <Selector size="sm" variant="ghost" width="100%" isLabelHidden label={label} isDisabled={isDisabled}
        placeholder={value || "Choose"} value={has ? value || UNSET : undefined}
        options={options.map((o) => ({ value: o.value || UNSET, label: o.label }))}
        onChange={(v) => onChange(v === UNSET ? "" : v)} />
    </div>
  );
}
