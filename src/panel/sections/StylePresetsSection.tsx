import React, { useState, useEffect, useCallback } from "react";
import { SelectDropdown } from "../controls";
import { Button, PropertySection, TextInput } from "../../ds";
import "./sections.css";

/** Visual properties carried by copy/paste style and saved presets */
const PRESET_PROPERTIES = [
  "background-color",
  "color",
  "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
  "border-top-style", "border-right-style", "border-bottom-style", "border-left-style",
  "border-top-color", "border-right-color", "border-bottom-color", "border-left-color",
  "border-top-left-radius", "border-top-right-radius",
  "border-bottom-right-radius", "border-bottom-left-radius",
  "box-shadow", "opacity", "filter",
  "font-family", "font-size", "font-weight",
  "line-height", "letter-spacing", "text-transform",
] as const;

interface StylePreset {
  name: string;
  styles: Record<string, string>;
}

interface StylePresetsSectionProps {
  computedStyles: Record<string, string>;
  onStyleChange: (property: string, value: string) => void;
}

/**
 * Figma-style saved styles: copy the selected element's visual style, paste
 * it onto another element, or save it as a named preset reusable across
 * pages. Applying goes through the normal style-change flow so every
 * property lands in the change tracker.
 */
export const StylePresetsSection: React.FC<StylePresetsSectionProps> = ({
  computedStyles,
  onStyleChange,
}) => {
  const [collapsed, setCollapsed] = useState(true);
  const [hasCopiedStyle, setHasCopiedStyle] = useState(false);
  const [presets, setPresets] = useState<StylePreset[]>([]);
  const [selectedPreset, setSelectedPreset] = useState("");
  const [savingName, setSavingName] = useState("");
  const [showSaveInput, setShowSaveInput] = useState(false);

  useEffect(() => {
    chrome.storage.local.get(["copiedStyle", "stylePresets"], (result) => {
      setHasCopiedStyle(Boolean(result.copiedStyle));
      const stored: StylePreset[] = result.stylePresets || [];
      setPresets(stored);
      if (stored.length > 0) setSelectedPreset(stored[0].name);
    });
  }, []);

  const snapshotStyles = useCallback((): Record<string, string> => {
    const styles: Record<string, string> = {};
    for (const prop of PRESET_PROPERTIES) {
      const value = computedStyles[prop];
      if (value) styles[prop] = value;
    }
    return styles;
  }, [computedStyles]);

  const applyStyles = useCallback(
    (styles: Record<string, string>) => {
      for (const [prop, value] of Object.entries(styles)) {
        if (computedStyles[prop] !== value) {
          onStyleChange(prop, value);
        }
      }
    },
    [computedStyles, onStyleChange]
  );

  const handleCopy = useCallback(() => {
    chrome.storage.local.set({ copiedStyle: snapshotStyles() }, () => {
      setHasCopiedStyle(true);
    });
  }, [snapshotStyles]);

  const handlePaste = useCallback(() => {
    chrome.storage.local.get("copiedStyle", (result) => {
      if (result.copiedStyle) applyStyles(result.copiedStyle);
    });
  }, [applyStyles]);

  const handleSavePreset = useCallback(() => {
    const name = savingName.trim();
    if (!name) return;
    const next = [
      ...presets.filter((p) => p.name !== name),
      { name, styles: snapshotStyles() },
    ];
    chrome.storage.local.set({ stylePresets: next }, () => {
      setPresets(next);
      setSelectedPreset(name);
      setSavingName("");
      setShowSaveInput(false);
    });
  }, [savingName, presets, snapshotStyles]);

  const handleApplyPreset = useCallback(() => {
    const preset = presets.find((p) => p.name === selectedPreset);
    if (preset) applyStyles(preset.styles);
  }, [presets, selectedPreset, applyStyles]);

  const handleDeletePreset = useCallback(() => {
    const next = presets.filter((p) => p.name !== selectedPreset);
    chrome.storage.local.set({ stylePresets: next }, () => {
      setPresets(next);
      setSelectedPreset(next[0]?.name || "");
    });
  }, [presets, selectedPreset]);

  return (
    <PropertySection title="Styles" isOpen={!collapsed} onToggle={() => setCollapsed((c) => !c)}>
      <div className="pd-section__row">
        <Button size="sm" label="Copy style" tooltip="Copy this element's fill, stroke, radius, shadow and typography" onClick={handleCopy} />
        <Button size="sm" label="Paste style" tooltip="Apply the copied style to this element" isDisabled={!hasCopiedStyle} onClick={handlePaste} />
        <Button size="sm" label="Save…" tooltip="Save this element's style as a named preset" onClick={() => setShowSaveInput((v) => !v)} />
      </div>
      {showSaveInput && (
        <div className="pd-section__row">
          <TextInput size="sm" isLabelHidden label="Preset name" placeholder="Preset name" value={savingName} onChange={setSavingName} onEnter={handleSavePreset} hasAutoFocus />
          <Button size="sm" variant="primary" label="Save" isDisabled={!savingName.trim()} onClick={handleSavePreset} />
        </div>
      )}
      {presets.length > 0 && (
        <div className="pd-section__row">
          <SelectDropdown label="Preset" isLabelHidden value={selectedPreset} options={presets.map((p) => ({ value: p.name, label: p.name }))} onChange={setSelectedPreset} />
          <Button size="sm" label="Apply" onClick={handleApplyPreset} />
          <Button size="sm" variant="destructive" label="Delete" onClick={handleDeletePreset} />
        </div>
      )}
    </PropertySection>
  );
};
