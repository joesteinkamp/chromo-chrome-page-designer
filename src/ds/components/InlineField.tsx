import { useEffect, useState } from "react";

interface Props {
  label: string;
  /** Names the field when `label` is empty because the name is shown elsewhere */
  ariaLabel?: string;
  value: string | number | undefined;
  onSave: (v: string) => void;
  placeholder?: string;
  /** id of a datalist with suggestions */
  list?: string;
  isWide?: boolean;
  isDisabled?: boolean;
}

/** A text field with its label on the same line. Saves on Enter or when you leave it; Escape puts the old value back. */
export function InlineField({ label, ariaLabel, value, onSave, placeholder, list, isWide, isDisabled }: Props) {
  const saved = String(value ?? "");
  const [v, setV] = useState(saved);
  useEffect(() => setV(saved), [saved]);
  const save = () => { if (v !== saved) onSave(v.trim()); };
  return (
    <label className={`ds-field ${isWide ? "ds-field--wide" : ""}`}>
      {label && <span className="ds-field__label">{label}</span>}
      <input className="ds-field__input" aria-label={ariaLabel} list={list} placeholder={placeholder} value={v} disabled={isDisabled} spellCheck={false}
        onChange={(e) => setV(e.target.value)} onBlur={save}
        onKeyDown={(e) => { if (e.key === "Enter") { save(); e.currentTarget.blur(); } if (e.key === "Escape") setV(saved); }} />
    </label>
  );
}
