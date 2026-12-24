export { Button, InlineField, InlineSelect, ModeMenu, Notice, Pin, PropertySection, SettingsPopover, Shortcut, ShortcutList, TextArea, ToggleGroup } from "../../src/ds";
import { SliderInput } from "../../src/panel/controls";
import "../../src/panel/panel.css";

/** Something to put inside a section. */
export const SliderLike = () => <SliderInput label="Opacity" value={80} min={0} max={100} suffix="%" onChange={() => {}} />;
