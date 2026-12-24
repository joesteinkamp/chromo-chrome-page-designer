import type { ReactNode } from "react";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Popover } from "@astryxdesign/core/Popover";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { GearIcon } from "../../panel/icons";

/** The gear beside a property, for settings that are not needed often. */
export function SettingsPopover({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Popover label={label} placement="below" alignment="end" width={260} padding={3} content={<div className="ds-settings">{children}</div>}>
      <IconButton size="sm" variant="ghost" label={label} tooltip={label} icon={<GearIcon size={14} />} />
    </Popover>
  );
}

interface Props<T extends string> {
  /** Names the gear button and the popover */
  label: string;
  legend: string;
  modes: ReadonlyArray<{ value: T; label: string }>;
  mode: T;
  onMode: (mode: T) => void;
  /** Settings above the modes */
  children?: ReactNode;
}

/** Settings that choose how a property is edited, such as one value or one per side. */
export function ModeMenu<T extends string>({ label, legend, modes, mode, onMode, children }: Props<T>) {
  return (
    <SettingsPopover label={label}>
      {children}
      <RadioList label={legend} size="sm" value={mode} onChange={(v: string) => onMode(v as T)}>
        {modes.map((m) => <RadioListItem key={m.value} value={m.value} label={m.label} />)}
      </RadioList>
    </SettingsPopover>
  );
}
