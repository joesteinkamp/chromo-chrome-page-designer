import React, { useState, useCallback } from "react";
import { NumberInput } from "./NumberInput";
import { LinkIcon, UnlinkIcon } from "../icons";
import { parseNumericValue } from "./mixed";
import { ToggleButton } from "../../ds";
import "./controls.css";

interface CornerRadiusInputProps {
  values: [string, string, string, string]; // TL, TR, BR, BL
  onChange: (values: [string, string, string, string]) => void;
  className?: string;
  pageValues?: number[];
}

const CORNER_LABELS = ["TL", "TR", "BR", "BL"] as const;

function parseRadius(v: string): number {
  // NaN → NumberInput renders the multi-selection "Mixed" placeholder
  return parseNumericValue(v, 0);
}

export const CornerRadiusInput: React.FC<CornerRadiusInputProps> = ({
  values,
  onChange,
  className,
  pageValues,
}) => {
  const [linked, setLinked] = useState(true);

  const handleLinkedChange = useCallback(
    (v: number) => {
      const str = `${v}px`;
      onChange([str, str, str, str]);
    },
    [onChange]
  );

  const handleCornerChange = useCallback(
    (index: number, v: number) => {
      const next: [string, string, string, string] = [...values];
      next[index] = `${v}px`;
      onChange(next);
    },
    [values, onChange]
  );

  return (
    <div className={`pd-corner-radius ${className || ""}`}>
      <div className="pd-corner-radius__linked-row">
        <ToggleButton size="sm" isIconOnly label="Link corners" tooltip={linked ? "Unlink corners" : "Link corners"} isPressed={linked} onPressedChange={setLinked} icon={linked ? <LinkIcon size={14} /> : <UnlinkIcon size={14} />} />
        {linked && (
          <NumberInput
            value={parseRadius(values[0])}
            onChange={handleLinkedChange}
            min={0}
            suffix="px"
            label="All"
            suggestions={pageValues}
          />
        )}
      </div>

      {!linked && (
        <div className="pd-corner-radius__unlinked">
          {CORNER_LABELS.map((corner, i) => (
            <NumberInput
              key={corner}
              value={parseRadius(values[i])}
              onChange={(v) => handleCornerChange(i, v)}
              min={0}
              suffix="px"
              label={corner}
              suggestions={pageValues}
            />
          ))}
        </div>
      )}
    </div>
  );
};
