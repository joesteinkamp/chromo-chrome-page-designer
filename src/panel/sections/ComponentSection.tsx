import React, { useCallback, useState } from "react";
import { NumberInput, SelectDropdown } from "../controls";
import type { ElementData } from "../../shared/types";
import type { Message } from "../../shared/messages";
import { CheckboxInput, InlineField, PropertySection } from "../../ds";
import "./sections.css";

interface ComponentSectionProps {
  componentInfo: NonNullable<ElementData["componentInfo"]>;
}

/**
 * Figma-style "Component" section: shows the detected framework component and
 * lets the designer edit its primitive props directly (variant, size, label…).
 * Prop edits map 1:1 to source code changes, so the exported changeset can say
 * "change variant to primary" instead of a pile of CSS overrides.
 */
export const ComponentSection: React.FC<ComponentSectionProps> = ({
  componentInfo,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const props = componentInfo.props || [];
  const framework = componentInfo.framework;
  const componentName = componentInfo.componentName;

  const sendProp = useCallback(
    (
      propName: string,
      propValue: string | number | boolean | null,
      propType: "string" | "number" | "boolean" | "null"
    ) => {
      if (!framework || framework === "angular" || framework === "astro" || !componentName) return;
      chrome.runtime.sendMessage({
        type: "APPLY_PROP",
        framework,
        componentName,
        propName,
        propValue,
        propType,
      } satisfies Message);
    },
    [framework, componentName]
  );

  if (!framework || !componentName || props.length === 0) return null;

  return (
    <PropertySection title={`Component · ${componentName}`} isOpen={!collapsed} onToggle={() => setCollapsed((c) => !c)}>
      {componentInfo.sourceFile && (
        <div className="pd-section__hint" title={componentInfo.sourceFile}>
          {componentInfo.sourceFile}
          {componentInfo.sourceLine ? `:${componentInfo.sourceLine}` : ""}
        </div>
      )}
      {props.map((prop) => (
        <div className="pd-section__row" key={prop.name}>
          <span className="pd-section__label" title={prop.name}>
            {prop.name}
          </span>
          <PropControl
            prop={prop}
            enumValues={componentInfo.enumValues?.[prop.name]}
            onCommit={sendProp}
          />
        </div>
      ))}
    </PropertySection>
  );
};

interface PropControlProps {
  prop: { name: string; value: string | number | boolean | null; type: "string" | "number" | "boolean" | "null" };
  enumValues?: string[];
  onCommit: (
    propName: string,
    propValue: string | number | boolean | null,
    propType: "string" | "number" | "boolean" | "null"
  ) => void;
}

const PropControl: React.FC<PropControlProps> = ({ prop, enumValues, onCommit }) => {
  if (prop.type === "boolean") {
    return (
      <CheckboxInput size="sm" isLabelHidden label={prop.name} value={Boolean(prop.value)} onChange={(v) => onCommit(prop.name, v, "boolean")} />
    );
  }

  if (prop.type === "number") {
    return (
      <NumberInput
        value={typeof prop.value === "number" ? prop.value : 0}
        onChange={(v) => onCommit(prop.name, v, "number")}
      />
    );
  }

  if (prop.type === "string" && enumValues && enumValues.length > 0) {
    return (
      <SelectDropdown
        label={prop.name}
        isLabelHidden
        value={String(prop.value ?? "")}
        options={enumValues.map((v) => ({ value: v, label: v }))}
        onChange={(v) => onCommit(prop.name, v, "string")}
      />
    );
  }

  return <InlineField label="" ariaLabel={prop.name} value={String(prop.value ?? "")} onSave={(v) => onCommit(prop.name, v, "string")} />;
};
