import { useState } from "react";
import type { Specimens } from "../frame";
import { Button, InlineField, InlineSelect, ModeMenu, Notice, Pin, PropertySection, SettingsPopover, Shortcut, ShortcutList, SliderLike, TextArea, ToggleGroup } from "./chromo-parts";
import { AlignCenterIcon, AlignLeftIcon, AlignRightIcon } from "../../src/panel/icons";
import { Pressed, Row, State } from "./State";

function Hold<T>({ start, children }: { start: T; children: (v: T, set: (v: T) => void) => React.ReactNode }) { const [v, set] = useState(start); return <>{children(v, set)}</>; }
const nop = () => {};
const ALIGN = [{ value: "left", label: "Left", icon: <AlignLeftIcon size={14} /> }, { value: "center", label: "Center", icon: <AlignCenterIcon size={14} /> }, { value: "right", label: "Right", icon: <AlignRightIcon size={14} /> }];
const DIRECTIONS = [{ value: "row", label: "Across" }, { value: "column", label: "Down" }];

export default {
  "property-section": () => <>
    <State panel name="Open" width={320}><Hold<boolean> start>{(v, set) => <PropertySection title="Fill" isOpen={v} onToggle={() => set(!v)}><SliderLike /></PropertySection>}</Hold></State>
    <State panel name="Closed" width={320}><Hold start={false}>{(v, set) => <PropertySection title="Fill" isOpen={v} onToggle={() => set(!v)}><SliderLike /></PropertySection>}</Hold></State>
    <State panel name="Not on the element yet" note="Plus adds it" width={320}><PropertySection title="Shadow" isOpen={false} onToggle={nop} onAdd={nop} /></State>
    <State panel name="Can be taken off" note="Minus removes it" width={320}><PropertySection title="Shadow" isOpen onToggle={nop} onRemove={nop}><SliderLike /></PropertySection></State>
    <State panel name="Does nothing here" width={320}><PropertySection title="Fill" isOpen={false} isUnavailable onToggle={nop} /></State>
  </>,
  "inline-field": () => <>
    <State name="Filled" width={200}><Hold start="400">{(v, set) => <InlineField label="W" value={v} onSave={set} />}</Hold></State>
    <State name="Empty" width={200}><InlineField label="H" value="" placeholder="Auto" onSave={nop} /></State>
    <State name="Disabled" width={200}><InlineField label="Path" value="/pricing" isDisabled onSave={nop} /></State>
    <State name="Label elsewhere" width={200}><InlineField label="" ariaLabel="Prop value" value="Shop the twelve" onSave={nop} /></State>
  </>,
  "inline-select": () => <>
    <State name="Chosen" width={220}><Hold start="row">{(v, set) => <InlineSelect label="Direction" value={v} options={DIRECTIONS} onChange={set} />}</Hold></State>
    <State name="Not set" width={220}><Hold start="">{(v, set) => <InlineSelect label="Spread" value={v} options={[{ value: "", label: "Packed" }, { value: "center", label: "Center" }]} onChange={set} />}</Hold></State>
    <State name="A value that is not in the list" width={220}><InlineSelect label="Wrap" value="wrap-reverse" options={DIRECTIONS} onChange={nop} /></State>
    <State name="Disabled" width={220}><InlineSelect label="Direction" value="row" isDisabled options={DIRECTIONS} onChange={nop} /></State>
  </>,
  "toggle-group": () => <>
    <State name="Icons" width={200}><Hold<string | null> start="left">{(v, set) => <ToggleGroup label="Text align" options={ALIGN} value={v} onChange={set} />}</Hold></State>
    <State name="Text" width={200}><Hold<string | null> start="row">{(v, set) => <ToggleGroup label="Direction" options={DIRECTIONS} value={v} onChange={set} />}</Hold></State>
    <State name="Mixed selection" note="None is on" width={200}><ToggleGroup label="Text align" options={ALIGN} value={null} onChange={nop} /></State>
  </>,
  settings: () => <>
    <State name="Gear with modes" note="Open"><Pressed name="Padding settings"><Hold start="all">{(v, set) => <ModeMenu label="Padding settings" legend="Edit padding" mode={v} onMode={set} modes={[{ value: "all", label: "All sides" }, { value: "axis", label: "Across and down" }, { value: "each", label: "Each side" }]} />}</Hold></Pressed></State>
    <State name="Gear with other settings" note="Press the gear to open it"><SettingsPopover label="Size settings"><InlineField label="Min W" value="0" onSave={nop} /><InlineField label="Max W" value="" placeholder="None" onSave={nop} /></SettingsPopover></State>
  </>,
  notice: () => <>
    <State name="Error" width={320}><Notice tone="error">That did not finish. Open the details to see why.</Notice></State>
    <State name="Success" width={320}><Notice tone="success">Added 2 new items.</Notice></State>
    <State name="Warning" width={320}><Notice tone="warning">Before is out of date.</Notice></State>
    <State name="Neutral" width={320}><Notice>You changed this page before.</Notice></State>
    <State name="A question" width={320}><Notice tone="warning" title="Close this session?" actions={<><Button size="sm" variant="destructive" label="Discard changes" /><Button size="sm" label="Cancel" /></>}>Changes you have not kept are deleted.</Notice></State>
    <State name="A question with a field" width={320}><Notice tone="warning" title="Check this before an agent sees it" actions={<Button size="sm" variant="primary" label="Use as prompt" />}><TextArea size="sm" label="Instruction" isLabelHidden rows={2} value="Prices need a pound sign." onChange={nop} /></Notice></State>
  </>,
  pin: () => <><State name="Open and resolved"><Row><Pin n={1} /><Pin n={12} /><Pin n={3} isDone /></Row></State><State name="As a button" note="On the canvas"><Row><Pin n={1} onClick={nop} /><Pin n={3} isDone onClick={nop} /></Row></State></>,
  shortcuts: () => <State name="Keys, gestures and both" width={320}><ShortcutList><Shortcut keys="mod+z">Undo</Shortcut><Shortcut gesture="Double-click">Edit text</Shortcut><Shortcut keys="alt" gesture="Hover">Measure distance</Shortcut><Shortcut keys={["mod+c", "mod+v"]}>Copy / paste element</Shortcut></ShortcutList></State>,
} satisfies Specimens;
