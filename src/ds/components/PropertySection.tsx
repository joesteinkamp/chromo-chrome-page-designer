import type { ReactNode } from "react";
import { IconButton } from "@astryxdesign/core/IconButton";
import { ChevronDown, MinusIcon, PlusIcon } from "../../panel/icons";

interface Props {
  title: ReactNode;
  isOpen: boolean;
  onToggle: () => void;
  /** Shows + while closed, for a property the element does not have yet */
  onAdd?: () => void;
  addLabel?: string;
  /** Shows −, to take the property off the element */
  onRemove?: () => void;
  removeLabel?: string;
  /** More buttons, before + and − */
  actions?: ReactNode;
  /** The property does nothing on this element */
  isUnavailable?: boolean;
  /** Always shown, even when closed. For popovers */
  popover?: ReactNode;
  children?: ReactNode;
}

/** One group of properties in the inspector. */
export function PropertySection({ title, isOpen, onToggle, onAdd, addLabel, onRemove, removeLabel, actions, isUnavailable, popover, children }: Props) {
  const name = typeof title === "string" ? title.toLowerCase() : "property";
  return (
    <section className={`pd-section ${isUnavailable ? "pd-section--disabled" : ""}`}>
      <div className="pd-section__header">
        <button type="button" className="pd-section__toggle" aria-expanded={isOpen} onClick={onToggle}>
          <span className="pd-section__title">{title}{isUnavailable ? " (N/A)" : ""}</span>
          <span className={`pd-section__arrow ${isOpen ? "" : "pd-section__arrow--collapsed"}`}><ChevronDown size={12} /></span>
        </button>
        <div className="pd-section__actions">
          {actions}
          {onRemove && <IconButton size="sm" variant="ghost" label={removeLabel ?? `Remove ${name}`} tooltip={removeLabel ?? `Remove ${name}`} icon={<MinusIcon size={12} />} onClick={onRemove} />}
          {onAdd && <IconButton size="sm" variant="ghost" label={addLabel ?? `Add ${name}`} tooltip={addLabel ?? `Add ${name}`} icon={<PlusIcon size={12} />} onClick={onAdd} />}
        </div>
        {popover}
      </div>
      {isOpen && <div className="pd-section__content">{children}</div>}
    </section>
  );
}
