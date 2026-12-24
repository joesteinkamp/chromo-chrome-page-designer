import React, { useState, useCallback, useEffect } from "react";
import { ColorPicker, GradientEditor, NumberInput, SelectDropdown } from "../controls";
import { VarLabel } from "./VarLabel";
import { isGradient, parseGradient, buildGradient, defaultGradient } from "../../shared/gradient";
import { isMixedValue, parseNumericValue } from "../controls/mixed";
import { ModeMenu, PropertySection, SegmentedControl, SegmentedControlItem } from "../../ds";
import "./sections.css";

interface StrokeSectionProps {
  computedStyles: Record<string, string>;
  authoredStyles?: Record<string, string>;
  pageColors?: string[];
  pageStrokeWidths?: number[];
  designTokens?: Array<{ name: string; value: string }>;
  onStyleChange: (property: string, value: string) => void;
}

type StrokeMode = "single" | "sides";
const STROKE_MODES = [
  { value: "single", label: "One value for all sides" },
  { value: "sides", label: "Top / Right / Bottom / Left" },
] as const;

const BORDER_STYLE_OPTIONS = [
  { value: "none", label: "None" },
  { value: "solid", label: "Solid" },
  { value: "dashed", label: "Dashed" },
  { value: "dotted", label: "Dotted" },
];

const SIDE_PROPS = [
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
] as const;

const SIDE_STYLE_PROPS = [
  "border-top-style",
  "border-right-style",
  "border-bottom-style",
  "border-left-style",
];

function parsePx(val: string): number {
  // NaN → NumberInput renders the multi-selection "Mixed" placeholder
  return parseNumericValue(val, 0);
}

function detectMode(widths: string[]): StrokeMode {
  if (widths[0] === widths[1] && widths[1] === widths[2] && widths[2] === widths[3]) return "single";
  return "sides";
}

export const StrokeSection: React.FC<StrokeSectionProps> = ({
  computedStyles,
  authoredStyles,
  pageColors,
  pageStrokeWidths,
  designTokens,
  onStyleChange,
}) => {
  const sideColors = [
    computedStyles["border-top-color"] || "rgb(0, 0, 0)",
    computedStyles["border-right-color"] || "rgb(0, 0, 0)",
    computedStyles["border-bottom-color"] || "rgb(0, 0, 0)",
    computedStyles["border-left-color"] || "rgb(0, 0, 0)",
  ];
  const sideStyles = [
    computedStyles["border-top-style"] || "none",
    computedStyles["border-right-style"] || "none",
    computedStyles["border-bottom-style"] || "none",
    computedStyles["border-left-style"] || "none",
  ];
  const sideWidths: [string, string, string, string] = [
    computedStyles["border-top-width"] || "0px",
    computedStyles["border-right-width"] || "0px",
    computedStyles["border-bottom-width"] || "0px",
    computedStyles["border-left-width"] || "0px",
  ];

  const activeSide = sideStyles.findIndex((s, i) => s !== "none" && parsePx(sideWidths[i]) > 0);
  const borderColor = activeSide >= 0 ? sideColors[activeSide] : sideColors[0];
  const borderStyle = activeSide >= 0 ? sideStyles[activeSide] : sideStyles[0];

  // Gradient stroke via border-image (square corners — a border-image limitation).
  const borderImage = computedStyles["border-image-source"] || "none";
  const hasGradient = isGradient(borderImage);

  const hasValue =
    hasGradient || sideStyles.some((s, i) => s !== "none" && parsePx(sideWidths[i]) > 0);
  const [collapsed, setCollapsed] = useState(!hasValue);
  useEffect(() => { setCollapsed(!hasValue); }, [hasValue]);

  const [mode, setMode] = useState<StrokeMode>(() => detectMode(sideWidths));

  // Auto-upgrade mode when sides differ
  useEffect(() => {
    const needed = detectMode(sideWidths);
    if (needed === "sides" && mode !== "sides") setMode("sides");
  }, [sideWidths]);

  const ensureBorderStyle = useCallback(
    (width: number) => {
      // Mixed border-style still needs a concrete style for the width to show
      if (width > 0 && (borderStyle === "none" || isMixedValue(borderStyle))) {
        onStyleChange("border-style", "solid");
      }
    },
    [borderStyle, onStyleChange]
  );

  const handleColorChange = useCallback(
    (v: string) => { onStyleChange("border-color", v); },
    [onStyleChange]
  );

  const handleWidthChange = useCallback(
    (v: number) => {
      ensureBorderStyle(v);
      onStyleChange("border-width", `${v}px`);
    },
    [onStyleChange, ensureBorderStyle]
  );

  const handleSideWidthChange = useCallback(
    (index: number, v: number) => {
      if (v > 0 && sideStyles[index] === "none") {
        onStyleChange(SIDE_STYLE_PROPS[index], "solid");
      }
      onStyleChange(SIDE_PROPS[index], `${v}px`);
    },
    [onStyleChange, sideStyles]
  );

  const handleStyleChange = useCallback(
    (v: string) => { onStyleChange("border-style", v); },
    [onStyleChange]
  );

  const handleGradientChange = useCallback(
    (css: string) => { onStyleChange("border-image-source", css); },
    [onStyleChange]
  );

  const switchToGradient = useCallback(() => {
    // border-image only paints when there's a visible solid border to fill.
    if (borderStyle === "none" || isMixedValue(borderStyle)) {
      onStyleChange("border-style", "solid");
    }
    if (sideWidths.every((w) => parsePx(w) === 0)) onStyleChange("border-width", "2px");
    onStyleChange("border-image-slice", "1");
    // Never seed from the multi-selection Mixed sentinel — it isn't a color
    const seed = isMixedValue(borderColor) ? "#4f9eff" : borderColor;
    onStyleChange("border-image-source", buildGradient(defaultGradient(seed)));
  }, [borderStyle, sideWidths, borderColor, onStyleChange]);

  const handleRemove = useCallback(() => {
    // Clear the border entirely — width, style, and any gradient stroke.
    onStyleChange("border-image-source", "none");
    onStyleChange("border-style", "none");
    onStyleChange("border-width", "0px");
  }, [onStyleChange]);

  const switchToSolid = useCallback(() => {
    // Promote the gradient's first stop to a flat border color, then drop it.
    const parsed = parseGradient(borderImage);
    const firstColor = parsed?.stops[0]?.color;
    onStyleChange("border-image-source", "none");
    if (firstColor) onStyleChange("border-color", firstColor);
  }, [borderImage, onStyleChange]);

  const strokeOptions = (
    <ModeMenu label="Stroke options" legend="Stroke width" modes={STROKE_MODES} mode={mode} onMode={setMode}>
      <SelectDropdown label="Stroke type" value={borderStyle} options={BORDER_STYLE_OPTIONS} onChange={handleStyleChange} />
    </ModeMenu>
  );

  return (
    <PropertySection title="Stroke" isOpen={!collapsed} onToggle={() => setCollapsed((c) => !c)} onAdd={collapsed && !hasValue ? () => setCollapsed(false) : undefined} onRemove={hasValue ? handleRemove : undefined} actions={strokeOptions}>
      {/* Solid / Gradient toggle */}
      <SegmentedControl size="sm" layout="fill" label="Stroke type" value={hasGradient ? "gradient" : "solid"} onChange={(v: string) => (v === "gradient" ? switchToGradient : switchToSolid)()}>
        <SegmentedControlItem value="solid" label="Solid" />
        <SegmentedControlItem value="gradient" label="Gradient" />
      </SegmentedControl>

      {/* Color (solid) or gradient editor */}
      {hasGradient ? (
        <GradientEditor
          value={borderImage}
          onChange={handleGradientChange}
          designTokens={designTokens}
          pageColors={pageColors}
        />
      ) : (
        mode === "single" ? (
          <div className="pd-section__row pd-section__row--half">
            <ColorPicker
              value={borderColor}
              onChange={handleColorChange}
              pageColors={pageColors}
            />
            <NumberInput
              name="Stroke width"
              value={parsePx(sideWidths[0])}
              onChange={handleWidthChange}
              min={0}
              suffix="px"
              suggestions={pageStrokeWidths}
            />
          </div>
        ) : (
          <div className="pd-section__row">
            <ColorPicker
              value={borderColor}
              onChange={handleColorChange}
              pageColors={pageColors}
            />
          </div>
        )
      )}

      {/* Width controls in sides mode (shown for both solid and gradient) */}
      {mode === "sides" && (
        <>
          <div className="pd-section__row pd-section__row--half">
            <NumberInput label="T" value={parsePx(sideWidths[0])} onChange={(v) => handleSideWidthChange(0, v)} min={0} suffix="px" suggestions={pageStrokeWidths} />
            <NumberInput label="R" value={parsePx(sideWidths[1])} onChange={(v) => handleSideWidthChange(1, v)} min={0} suffix="px" suggestions={pageStrokeWidths} />
          </div>
          <div className="pd-section__row pd-section__row--half">
            <NumberInput label="B" value={parsePx(sideWidths[2])} onChange={(v) => handleSideWidthChange(2, v)} min={0} suffix="px" suggestions={pageStrokeWidths} />
            <NumberInput label="L" value={parsePx(sideWidths[3])} onChange={(v) => handleSideWidthChange(3, v)} min={0} suffix="px" suggestions={pageStrokeWidths} />
          </div>
        </>
      )}

      {/* Width control in single mode when a gradient is active (no color picker pairing) */}
      {mode === "single" && hasGradient && (
        <div className="pd-section__row pd-section__row--half">
          <NumberInput
            label="W"
            value={parsePx(sideWidths[0])}
            onChange={handleWidthChange}
            min={0}
            suffix="px"
            suggestions={pageStrokeWidths}
          />
          <span />
        </div>
      )}

      <VarLabel authoredStyles={authoredStyles} property={["border-color", "border-top-color"]} />
    </PropertySection>
  );
};
