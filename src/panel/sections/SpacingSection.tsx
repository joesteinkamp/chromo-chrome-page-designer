import React, { useState, useCallback, useEffect } from "react";
import { NumberInput } from "../controls";
import { parseNumericValue } from "../controls/mixed";
import { ModeMenu, PropertySection } from "../../ds";
import "./sections.css";

interface SpacingSectionProps {
  computedStyles: Record<string, string>;
  authoredStyles?: Record<string, string>;
  onStyleChange: (property: string, value: string) => void;
  pageValues?: number[];
}

type SpacingMode = "single" | "hv" | "sides";
const SPACING_MODES = [
  { value: "single", label: "One value for all sides" },
  { value: "hv", label: "Vertical / Horizontal" },
  { value: "sides", label: "Top / Right / Bottom / Left" },
] as const;

const ALL_PROPS = [
  "padding-top", "padding-right", "padding-bottom", "padding-left",
  "margin-top", "margin-right", "margin-bottom", "margin-left",
];

function px(val: string | undefined): number {
  // NaN → NumberInput renders the multi-selection "Mixed" placeholder
  return parseNumericValue(val, 0);
}

function detectMode(t: number, r: number, b: number, l: number): SpacingMode {
  if (t === b && l === r && t === l) return "single";
  if (t === b && l === r) return "hv";
  return "sides";
}

interface SpacingGroupProps {
  label: string;
  top: number;
  right: number;
  bottom: number;
  left: number;
  min?: number;
  onChangeAll: (v: number) => void;
  onChangeHoriz: (v: number) => void;
  onChangeVert: (v: number) => void;
  onChangeSide: (side: string, v: number) => void;
  sidePrefix: string;
  pageValues?: number[];
}

function SpacingGroup({
  label, top, right, bottom, left, min,
  onChangeAll, onChangeHoriz, onChangeVert, onChangeSide, sidePrefix,
  pageValues,
}: SpacingGroupProps) {
  const [mode, setMode] = useState<SpacingMode>(() => detectMode(top, right, bottom, left));

  // Auto-upgrade mode if values diverge
  useEffect(() => {
    const needed = detectMode(top, right, bottom, left);
    if (needed === "sides" && mode !== "sides") setMode("sides");
    else if (needed === "hv" && mode === "single") setMode("hv");
  }, [top, right, bottom, left]);

  return (
    <div className="pd-spacing__group">
      <div className="pd-spacing__group-header">
        <span className="pd-spacing__group-label">{label}</span>
        <ModeMenu label={`${label} options`} legend={`${label} values`} modes={SPACING_MODES} mode={mode} onMode={setMode} />
      </div>

      {mode === "single" && (
        <div className="pd-section__row">
          <NumberInput name={label} value={top} onChange={onChangeAll} min={min} suffix="px" suggestions={pageValues} />
        </div>
      )}

      {mode === "hv" && (
        <div className="pd-section__row pd-section__row--half">
          <NumberInput name={`${label} vertical`} label={"\u2195"} value={top} onChange={onChangeVert} min={min} suffix="px" suggestions={pageValues} />
          <NumberInput name={`${label} horizontal`} label={"\u2194"} value={left} onChange={onChangeHoriz} min={min} suffix="px" suggestions={pageValues} />
        </div>
      )}

      {mode === "sides" && (
        <>
          <div className="pd-section__row pd-section__row--half">
            <NumberInput label="T" value={top} onChange={(v) => onChangeSide(`${sidePrefix}-top`, v)} min={min} suffix="px" suggestions={pageValues} />
            <NumberInput label="R" value={right} onChange={(v) => onChangeSide(`${sidePrefix}-right`, v)} min={min} suffix="px" suggestions={pageValues} />
          </div>
          <div className="pd-section__row pd-section__row--half">
            <NumberInput label="B" value={bottom} onChange={(v) => onChangeSide(`${sidePrefix}-bottom`, v)} min={min} suffix="px" suggestions={pageValues} />
            <NumberInput label="L" value={left} onChange={(v) => onChangeSide(`${sidePrefix}-left`, v)} min={min} suffix="px" suggestions={pageValues} />
          </div>
        </>
      )}
    </div>
  );
}

export const SpacingSection: React.FC<SpacingSectionProps> = ({
  computedStyles,
  onStyleChange,
  pageValues,
}) => {
  const hasValue = ALL_PROPS.some((p) => {
    const v = computedStyles[p] || "0px";
    return v !== "0px" && v !== "0";
  });
  const [collapsed, setCollapsed] = useState(!hasValue);
  useEffect(() => { setCollapsed(!hasValue); }, [hasValue]);

  const padT = px(computedStyles["padding-top"]);
  const padR = px(computedStyles["padding-right"]);
  const padB = px(computedStyles["padding-bottom"]);
  const padL = px(computedStyles["padding-left"]);
  const marT = px(computedStyles["margin-top"]);
  const marR = px(computedStyles["margin-right"]);
  const marB = px(computedStyles["margin-bottom"]);
  const marL = px(computedStyles["margin-left"]);

  const handlePadAll = useCallback(
    (v: number) => { onStyleChange("padding", `${v}px`); },
    [onStyleChange]
  );
  const handlePadHoriz = useCallback(
    (v: number) => { const s = `${v}px`; onStyleChange("padding-left", s); onStyleChange("padding-right", s); },
    [onStyleChange]
  );
  const handlePadVert = useCallback(
    (v: number) => { const s = `${v}px`; onStyleChange("padding-top", s); onStyleChange("padding-bottom", s); },
    [onStyleChange]
  );
  const handleMarAll = useCallback(
    (v: number) => { onStyleChange("margin", `${v}px`); },
    [onStyleChange]
  );
  const handleMarHoriz = useCallback(
    (v: number) => { const s = `${v}px`; onStyleChange("margin-left", s); onStyleChange("margin-right", s); },
    [onStyleChange]
  );
  const handleMarVert = useCallback(
    (v: number) => { const s = `${v}px`; onStyleChange("margin-top", s); onStyleChange("margin-bottom", s); },
    [onStyleChange]
  );
  const handleSide = useCallback(
    (prop: string, v: number) => onStyleChange(prop, `${v}px`),
    [onStyleChange]
  );

  return (
    <PropertySection title="Spacing" isOpen={!collapsed} onToggle={() => setCollapsed((c) => !c)} onAdd={collapsed && !hasValue ? () => setCollapsed(false) : undefined}>
      <SpacingGroup
        label="Padding"
        top={padT} right={padR} bottom={padB} left={padL}
        min={0}
        onChangeAll={handlePadAll}
        onChangeHoriz={handlePadHoriz}
        onChangeVert={handlePadVert}
        onChangeSide={handleSide}
        sidePrefix="padding"
        pageValues={pageValues}
      />
      <SpacingGroup
        label="Margin"
        top={marT} right={marR} bottom={marB} left={marL}
        onChangeAll={handleMarAll}
        onChangeHoriz={handleMarHoriz}
        onChangeVert={handleMarVert}
        onChangeSide={handleSide}
        sidePrefix="margin"
        pageValues={pageValues}
      />
    </PropertySection>
  );
};
