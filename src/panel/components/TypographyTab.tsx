import { useCallback, useMemo, useState } from "react";
import { NumberInput, SelectDropdown, ColorPicker, FontPicker } from "../controls";
import { ALL_FONTS } from "../../shared/google-fonts";
import { isMixedValue, parseNumericValue } from "../controls/mixed";
import {
  AlignLeftIcon,
  AlignCenterIcon,
  AlignRightIcon,
  AlignJustifyIcon,
  AlignTopIcon,
  AlignMiddleIcon,
  AlignBottomIcon,
} from "../icons";
import { PropertySection, SettingsPopover, ToggleButton, ToggleGroup, type ToggleOption } from "../../ds";

interface Props {
  computedStyles: Record<string, string>;
  onStyleChange: (property: string, value: string) => void;
}

const FONT_WEIGHT_OPTIONS = [
  { value: "100", label: "Thin" },
  { value: "200", label: "ExtraLight" },
  { value: "300", label: "Light" },
  { value: "400", label: "Regular" },
  { value: "500", label: "Medium" },
  { value: "600", label: "SemiBold" },
  { value: "700", label: "Bold" },
  { value: "800", label: "ExtraBold" },
  { value: "900", label: "Black" },
];

const ALIGNMENT_OPTIONS: readonly ToggleOption[] = [
  { value: "left", label: "Align left", icon: <AlignLeftIcon size={14} /> },
  { value: "center", label: "Align center", icon: <AlignCenterIcon size={14} /> },
  { value: "right", label: "Align right", icon: <AlignRightIcon size={14} /> },
];

const ALIGNMENT_OPTIONS_ADVANCED: readonly ToggleOption[] = [
  ...ALIGNMENT_OPTIONS,
  { value: "justify", label: "Justify", icon: <AlignJustifyIcon size={14} /> },
];

const VERTICAL_ALIGN_OPTIONS: readonly ToggleOption[] = [
  { value: "flex-start", label: "Align top", icon: <AlignTopIcon size={14} /> },
  { value: "center", label: "Align middle", icon: <AlignMiddleIcon size={14} /> },
  { value: "flex-end", label: "Align bottom", icon: <AlignBottomIcon size={14} /> },
];

function normalizeAlignItems(raw: string | undefined): string {
  if (!raw) return "flex-start";
  if (raw === "start" || raw === "flex-start" || raw === "normal") return "flex-start";
  if (raw === "end" || raw === "flex-end") return "flex-end";
  if (raw === "center") return "center";
  return raw;
}

const TRANSFORM_OPTIONS: readonly ToggleOption[] = [
  { value: "none", label: "As typed", icon: "—" },
  { value: "uppercase", label: "Uppercase", icon: "AA" },
  { value: "lowercase", label: "Lowercase", icon: "aa" },
  { value: "capitalize", label: "Capitalize", icon: "Aa" },
];

const TRUNCATE_OPTIONS: readonly ToggleOption[] = [
  { value: "off", label: "No truncation", icon: "—" },
  { value: "on", label: "Truncate with ellipsis", icon: "A…" },
];

const DECORATION_OPTIONS: readonly ToggleOption[] = [
  { value: "none", label: "No decoration", icon: "—" },
  { value: "underline", label: "Underline", icon: <u>U</u> },
  { value: "line-through", label: "Strikethrough", icon: <s>S</s> },
];

function parsePx(val: string | undefined): number {
  // NaN → NumberInput renders the multi-selection "Mixed" placeholder
  const n = parseNumericValue(val, 0);
  return Number.isNaN(n) ? n : Math.round(n * 100) / 100;
}

function resolveFamily(val: string | undefined): string {
  if (!val) return "Inter";
  if (isMixedValue(val)) return "Mixed";
  const first = val.split(",")[0].trim().replace(/^["']|["']$/g, "");
  for (const f of ALL_FONTS) {
    if (first.toLowerCase() === f.value.toLowerCase()) return f.value;
  }
  return first || "Inter";
}

function resolveWeight(val: string | undefined): string {
  if (!val) return "400";
  if (isMixedValue(val)) return val;
  const n = parseInt(val, 10);
  if (!isNaN(n)) {
    const clamped = Math.round(n / 100) * 100;
    const s = String(Math.max(100, Math.min(900, clamped)));
    return FONT_WEIGHT_OPTIONS.some((o) => o.value === s) ? s : "400";
  }
  return "400";
}

export function TypographyTab({ computedStyles, onStyleChange }: Props) {
  const [collapsed, setCollapsed] = useState(false);

  const fontFamily = useMemo(
    () => resolveFamily(computedStyles["font-family"]),
    [computedStyles["font-family"]]
  );
  const fontWeight = useMemo(
    () => resolveWeight(computedStyles["font-weight"]),
    [computedStyles["font-weight"]]
  );
  const fontSize = useMemo(
    () => parsePx(computedStyles["font-size"]),
    [computedStyles["font-size"]]
  );
  const lineHeight = useMemo(() => {
    const raw = computedStyles["line-height"];
    if (!raw || raw === "normal") return Math.round(fontSize * 1.2 * 100) / 100;
    return parsePx(raw);
  }, [computedStyles["line-height"], fontSize]);
  const letterSpacing = useMemo(() => {
    const raw = computedStyles["letter-spacing"];
    if (!raw || raw === "normal") return 0;
    return parsePx(raw);
  }, [computedStyles["letter-spacing"]]);
  const textAlign = computedStyles["text-align"] || "left";
  const verticalAlign = useMemo(
    () => normalizeAlignItems(computedStyles["align-items"]),
    [computedStyles["align-items"]]
  );
  const textTransform = computedStyles["text-transform"] || "none";
  const textColor = computedStyles["color"] || "#000000";
  const textDecoration = useMemo(() => {
    const raw = computedStyles["text-decoration"] || computedStyles["text-decoration-line"] || "none";
    if (raw.includes("underline")) return "underline";
    if (raw.includes("line-through")) return "line-through";
    return "none";
  }, [computedStyles["text-decoration"], computedStyles["text-decoration-line"]]);
  const truncate = useMemo(() => {
    const whiteSpace = computedStyles["white-space"] || "";
    const textOverflow = computedStyles["text-overflow"] || "";
    return textOverflow === "ellipsis" && whiteSpace === "nowrap" ? "on" : "off";
  }, [computedStyles["white-space"], computedStyles["text-overflow"]]);

  const handleFontFamily = useCallback((v: string) => onStyleChange("font-family", v), [onStyleChange]);
  const handleFontWeight = useCallback((v: string) => onStyleChange("font-weight", v), [onStyleChange]);
  const isItalic = (computedStyles["font-style"] || "normal").startsWith("italic") ||
    (computedStyles["font-style"] || "").startsWith("oblique");
  const handleItalicToggle = useCallback(
    () => onStyleChange("font-style", isItalic ? "normal" : "italic"),
    [onStyleChange, isItalic]
  );
  const handleFontSize = useCallback((v: number) => onStyleChange("font-size", `${v}px`), [onStyleChange]);
  const handleLineHeight = useCallback((v: number) => onStyleChange("line-height", `${v}px`), [onStyleChange]);
  const handleLetterSpacing = useCallback((v: number) => onStyleChange("letter-spacing", `${v}px`), [onStyleChange]);
  const handleTextAlign = useCallback((v: string) => onStyleChange("text-align", v), [onStyleChange]);
  const handleVerticalAlign = useCallback(
    (v: string) => onStyleChange("align-items", v),
    [onStyleChange]
  );
  const handleTextTransform = useCallback((v: string) => onStyleChange("text-transform", v), [onStyleChange]);
  const handleTextColor = useCallback((v: string) => onStyleChange("color", v), [onStyleChange]);
  const handleTextDecoration = useCallback((v: string) => onStyleChange("text-decoration", v), [onStyleChange]);
  const handleTruncate = useCallback(
    (v: string) => {
      if (v === "on") {
        onStyleChange("white-space", "nowrap");
        onStyleChange("overflow", "hidden");
        onStyleChange("text-overflow", "ellipsis");
      } else {
        onStyleChange("white-space", "normal");
        onStyleChange("text-overflow", "clip");
      }
    },
    [onStyleChange]
  );

  const details = [
    { label: "Alignment", options: ALIGNMENT_OPTIONS_ADVANCED, value: textAlign, onChange: handleTextAlign },
    { label: "Vertical", options: VERTICAL_ALIGN_OPTIONS, value: verticalAlign, onChange: handleVerticalAlign },
    { label: "Decoration", options: DECORATION_OPTIONS, value: textDecoration, onChange: handleTextDecoration },
    { label: "Case", options: TRANSFORM_OPTIONS, value: textTransform, onChange: handleTextTransform },
    { label: "Truncate text", options: TRUNCATE_OPTIONS, value: truncate, onChange: handleTruncate },
  ];

  return (
    <PropertySection title="Typography" isOpen={!collapsed} onToggle={() => setCollapsed((c) => !c)} actions={
      <SettingsPopover label="Type details">
        {details.map((d) => (
          <div key={d.label} className="pd-section__row">
            <span className="pd-section__label">{d.label}</span>
            <ToggleGroup {...d} />
          </div>
        ))}
      </SettingsPopover>
    }>
      <FontPicker value={fontFamily} onChange={handleFontFamily} />
      <div className="pd-section__row pd-section__row--half">
        <SelectDropdown label="Weight" isLabelHidden value={fontWeight} options={FONT_WEIGHT_OPTIONS} onChange={handleFontWeight} />
        <NumberInput name="Font size" value={fontSize} onChange={handleFontSize} min={1} max={999} suffix="px" />
      </div>
      <div className="pd-section__row pd-section__row--half">
        <NumberInput name="Line height" label="&#x2195;" value={lineHeight} onChange={handleLineHeight} min={0} step={0.1} suffix="px" />
        <NumberInput name="Letter spacing" label="|A|" value={letterSpacing} onChange={handleLetterSpacing} step={0.1} suffix="px" />
      </div>
      <div className="pd-section__row">
        <ToggleGroup label="Horizontal alignment" options={ALIGNMENT_OPTIONS} value={textAlign} onChange={handleTextAlign} />
        <ToggleGroup label="Vertical alignment" options={VERTICAL_ALIGN_OPTIONS} value={verticalAlign} onChange={handleVerticalAlign} />
        <ToggleButton size="sm" isIconOnly label="Italic" tooltip="Italic" icon={<em>I</em>} isPressed={isItalic} onPressedChange={handleItalicToggle} />
      </div>
      <ColorPicker value={textColor} onChange={handleTextColor} />
    </PropertySection>
  );
}
