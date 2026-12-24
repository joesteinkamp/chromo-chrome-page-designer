import React, { useCallback, useState } from "react";
import type { ElementData } from "../../shared/types";
import type { Message } from "../../shared/messages";
import { Badge, Button, CheckboxInput, Notice, ToggleButton, Token } from "../../ds";

const PSEUDO_STATES = [":hover", ":active", ":focus"] as const;

interface Props {
  data: ElementData;
  multiEdit: boolean;
  onToggleMultiEdit: () => void;
  multiSelectCount?: number;
}

export function ElementInfo({ data, multiEdit, onToggleMultiEdit, multiSelectCount }: Props) {
  const dimensions = `${Math.round(data.rect.width)} × ${Math.round(data.rect.height)}`;
  const hasMatches = data.matchCount > 0;
  const [hovOpen, setHovOpen] = useState(false);
  const [forcedStates, setForcedStates] = useState<string[]>([]);

  const handleWrap = useCallback(() => {
    chrome.runtime.sendMessage({ type: "WRAP_ELEMENT" } satisfies Message);
  }, []);

  const handleTogglePseudoState = useCallback((state: string) => {
    setForcedStates((prev) => {
      const next = prev.includes(state) ? prev.filter((s) => s !== state) : [...prev, state];
      chrome.runtime.sendMessage({ type: "FORCE_PSEUDO_STATE", states: next } satisfies Message);
      return next;
    });
  }, []);

  const handleBreadcrumbClick = useCallback(
    (e: React.MouseEvent<HTMLSpanElement>) => {
      const selector = e.currentTarget.dataset.selector;
      if (selector) {
        chrome.runtime.sendMessage({
          type: "SELECT_ELEMENT",
          selector,
        } satisfies Message);
      }
    },
    []
  );

  const handleBreadcrumbKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLSpanElement>) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const selector = e.currentTarget.dataset.selector;
        if (selector) {
          chrome.runtime.sendMessage({
            type: "SELECT_ELEMENT",
            selector,
          } satisfies Message);
        }
      }
    },
    []
  );

  // Prefer the trail with resolvable per-ancestor selectors; fall back to the
  // display string (segments then carry no selector and aren't clickable).
  const trail =
    data.breadcrumbTrail ??
    data.breadcrumb.split(" > ").map((label) => ({ label, selector: "" }));

  return (
    <div className="pd-element-info">
      <div className="pd-element-info__header">
        <span className="pd-element-info__tag">{data.tag}</span>
        {data.id && <span className="pd-element-info__id">#{data.id}</span>}
        <span className="pd-element-info__dims">{dimensions}</span>
        <Button size="sm" variant="ghost" label="Add container" tooltip="Wrap in container (⌘G)" onClick={handleWrap} />
      </div>

      {multiSelectCount ? (
        <Notice tone="neutral">{multiSelectCount} elements selected (Shift+Click to add)</Notice>
      ) : null}

      {data.classes.length > 0 && (
        <div className="pd-element-info__classes">
          {data.classes.slice(0, 4).map((cls) => (
            <Token key={cls} size="sm" label={`.${cls}`} />
          ))}
          {data.classes.length > 4 && (
            <Token size="sm" label={`+${data.classes.length - 4}`} />
          )}
        </div>
      )}

      <div className="pd-element-info__breadcrumb">
        {trail.map((seg, i) => {
          // The last segment is the current element; segments with no selector
          // (e.g. the iframe marker) aren't navigable.
          const clickable = i < trail.length - 1 && Boolean(seg.selector);
          return (
            <React.Fragment key={i}>
              {i > 0 && <span className="pd-element-info__breadcrumb-sep"> &gt; </span>}
              <span
                className={`pd-element-info__breadcrumb-part${clickable ? " pd-element-info__breadcrumb-part--clickable" : ""}`}
                data-selector={clickable ? seg.selector : undefined}
                onClick={clickable ? handleBreadcrumbClick : undefined}
                onKeyDown={clickable ? handleBreadcrumbKeyDown : undefined}
                role={clickable ? "button" : undefined}
                tabIndex={clickable ? 0 : undefined}
                title={clickable ? `Select ${seg.label}` : undefined}
              >
                {seg.label}
              </span>
            </React.Fragment>
          );
        })}
      </div>

      <div className="pd-element-info__badges">
        <div className="pd-element-info__badges-left">
          {data.isFlex && <Badge variant="purple" label="Auto layout" />}
          {data.isGrid && <Badge variant="orange" label="Grid" />}
          {data.isImage && <Badge variant="teal" label="Image" />}
          {data.hasTextContent && <Badge variant="blue" label="Text" />}
        </div>
        <ToggleButton size="sm" label=":hov" tooltip="Force element state" isPressed={hovOpen || forcedStates.length > 0} onPressedChange={() => setHovOpen((o) => !o)} />
      </div>

      {hovOpen && (
        <div className="pd-element-info__pseudo-states">
          {PSEUDO_STATES.map((state) => (
            <CheckboxInput key={state} size="sm" label={state} value={forcedStates.includes(state)} onChange={() => handleTogglePseudoState(state)} />
          ))}
        </div>
      )}

      {data.componentInfo?.componentName && (
        <div className="pd-element-info__component">
          <Badge variant="cyan" label={{ react: "React", vue: "Vue", svelte: "Svelte", angular: "Angular", astro: "Astro" }[data.componentInfo.framework ?? "react"]} />
          <span className="pd-element-info__component-name">
            {"<"}{data.componentInfo.componentName}{">"}
          </span>
          {data.componentInfo.sourceFile && (
            <span className="pd-element-info__component-source" title={data.componentInfo.sourceFile}>
              {data.componentInfo.sourceFile.replace(/^.*[/\\]/, "")}{data.componentInfo.sourceLine ? `:${data.componentInfo.sourceLine}` : ""}
            </span>
          )}
        </div>
      )}

      {hasMatches && (
        <ToggleButton size="sm" label={multiEdit ? `Editing all ${data.matchCount + 1} instances` : `Edit all ${data.matchCount + 1} matching`} isPressed={multiEdit} onPressedChange={onToggleMultiEdit} />
      )}
    </div>
  );
}
