import { useState } from "react";
import type { Specimens } from "../frame";
import {
  Badge, Banner, Button, CheckboxInput, Collapsible, Dialog, DialogHeader, DropdownMenu, EmptyState, Heading, IconButton, Kbd, Link, Popover, RadioList, RadioListItem,
  SegmentedControl, SegmentedControlItem, Selector, Spinner, StatusDot, Switch, Tab, TabList, Text, TextArea, TextInput, ToggleButton, Token,
} from "../../src/ds";
import { DiamondIcon, LayersIcon, ResponsiveIcon, UndoIcon } from "../../src/panel/icons";
import { Row, State } from "./State";

/** Keeps a control's value so it can be tried out. */
function Hold<T>({ start, children }: { start: T; children: (v: T, set: (v: T) => void) => React.ReactNode }) { const [v, set] = useState(start); return <>{children(v, set)}</>; }
const nop = () => {};
const PERMISSIONS = [{ value: "ask", label: "Ask first" }, { value: "edit", label: "Edit files freely" }, { value: "full", label: "Full access" }];
const error = { type: "error" as const, message: "That code does not match." };

export default {
  button: () => <>
    <State name="Primary" note="One per view"><Button variant="primary" label="Keep changes" /></State>
    <State name="Secondary"><Button label="Refresh" /></State>
    <State name="Ghost" note="For minor actions"><Button variant="ghost" label="Clear snapshots" /></State>
    <State name="Destructive"><Button variant="destructive" label="Discard changes" /></State>
    <State name="Disabled"><Row><Button variant="primary" label="Send" isDisabled /><Button label="Undo" isDisabled /><Button variant="ghost" label="Export" isDisabled /></Row></State>
    <State name="Loading"><Row><Button variant="primary" label="Send" isLoading /><Button label="Refresh" isLoading /></Row></State>
    <State name="Sizes" note="24, 28 and 32px"><Row>{(["sm", "md", "lg"] as const).map((s) => <Button key={s} size={s} label={`Size ${s}`} />)}</Row></State>
    <State name="With a tooltip"><Button label="Fit" tooltip="Fit everything (Shift+1)" /></State>
  </>,
  "icon-button": () => <>
    <State name="Ghost" note="The usual one in toolbars"><IconButton variant="ghost" label="Undo" tooltip="Undo" icon={<UndoIcon size={16} />} /></State>
    <State name="Secondary"><IconButton label="Undo" icon={<UndoIcon size={16} />} /></State>
    <State name="Disabled"><IconButton variant="ghost" label="Undo" isDisabled icon={<UndoIcon size={16} />} /></State>
    <State name="Sizes"><Row>{(["sm", "md", "lg"] as const).map((s) => <IconButton key={s} size={s} label={`Undo ${s}`} icon={<UndoIcon size={16} />} />)}</Row></State>
  </>,
  "toggle-button": () => <>
    <State name="Icon, off and on"><Row><Hold start={false}>{(v, set) => <ToggleButton size="sm" isIconOnly label="Layers pane" icon={<LayersIcon size={16} />} isPressed={v} onPressedChange={set} />}</Hold><Hold<boolean> start>{(v, set) => <ToggleButton size="sm" isIconOnly label="Viewport sizes" icon={<ResponsiveIcon size={16} />} isPressed={v} onPressedChange={set} />}</Hold></Row></State>
    <State name="Text, off and on"><Row><Hold start={false}>{(v, set) => <ToggleButton size="sm" label="Compare with Before" isPressed={v} onPressedChange={set} />}</Hold><Hold<boolean> start>{(v, set) => <ToggleButton size="sm" label="Auto layout" isPressed={v} onPressedChange={set} />}</Hold></Row></State>
    <State name="Disabled"><ToggleButton size="sm" label="Auto layout" isPressed={false} isDisabled onPressedChange={nop} /></State>
  </>,
  segmented: () => <>
    <State name="Two choices" width={340}><Hold start="a">{(v, set) => <SegmentedControl size="sm" layout="fill" label="Show" value={v} onChange={set}><SegmentedControlItem value="a" label="Design" /><SegmentedControlItem value="b" label="Changes (3)" /></SegmentedControl>}</Hold></State>
    <State name="Viewport sizes" width={340}><Hold start="768">{(v, set) => <SegmentedControl size="sm" layout="fill" label="Viewport size" value={v} onChange={set}>{[["375", "Mobile"], ["768", "Tablet"], ["1280", "Laptop"], ["full", "Full"]].map(([k, l]) => <SegmentedControlItem key={k} value={k} label={l} />)}</SegmentedControl>}</Hold></State>
    <State name="Disabled" width={340}><SegmentedControl size="sm" layout="fill" label="Show" isDisabled value="a" onChange={nop}><SegmentedControlItem value="a" label="Design" /><SegmentedControlItem value="b" label="Changes" /></SegmentedControl></State>
  </>,
  tabs: () => <State name="Panel sections" width={380}><Hold start="edit">{(v, set) => <TabList size="sm" layout="fill" hasDivider value={v} onChange={set} aria-label="Panel sections"><Tab value="edit" label="Edit" /><Tab value="agent" label="Agent" /><Tab value="comments" label="Comments" /></TabList>}</Hold></State>,
  "text-input": () => <>
    <State name="Empty" width={260}><Hold start="">{(v, set) => <TextInput size="sm" label="Setup command" placeholder="Optional, such as npm run codegen" value={v} onChange={set} />}</Hold></State>
    <State name="Filled" width={260}><Hold start="npm run dev">{(v, set) => <TextInput size="sm" label="Command that starts your site" value={v} onChange={set} />}</Hold></State>
    <State name="Label hidden" width={260}><Hold start="">{(v, set) => <TextInput size="sm" label="Reply" isLabelHidden placeholder="Reply" value={v} onChange={set} />}</Hold></State>
    <State name="Password" width={260}><Hold start="not-a-real-code">{(v, set) => <TextInput size="sm" type="password" label="Pairing code" value={v} onChange={set} />}</Hold></State>
    <State name="Error" width={260}><TextInput size="sm" label="Pairing code" value="1234" status={error} onChange={nop} /></State>
    <State name="Disabled" width={260}><TextInput size="sm" label="Path" value="/pricing" isDisabled onChange={nop} /></State>
    <State name="Medium" note="Used in options" width={260}><Hold start="">{(v, set) => <TextInput label="Anthropic API Key" placeholder="sk-ant-..." value={v} onChange={set} />}</Hold></State>
  </>,
  "text-area": () => <>
    <State name="Empty" width={300}><Hold start="">{(v, set) => <TextArea size="sm" label="Prompt" isLabelHidden rows={3} placeholder="What should change?" value={v} onChange={set} />}</Hold></State>
    <State name="Filled" width={300}><Hold start="Make the main button larger on phones.">{(v, set) => <TextArea size="sm" label="Instruction for the agent" rows={3} value={v} onChange={set} />}</Hold></State>
    <State name="Error" width={300}><TextArea size="sm" label="Comment" rows={2} value="" status={{ type: "error", message: "Write a comment first." }} onChange={nop} /></State>
    <State name="Disabled" width={300}><TextArea size="sm" label="Note for agents" rows={2} value="Use the shared button" isDisabled onChange={nop} /></State>
  </>,
  selector: () => <>
    <State name="Field" width={240}><Hold start="edit">{(v, set) => <Selector size="sm" label="Permissions" value={v} onChange={set} options={PERMISSIONS} />}</Hold></State>
    <State name="Ghost" note="In the prompt box" width={200}><Hold start="edit">{(v, set) => <Selector size="sm" variant="ghost" label="Permissions" isLabelHidden value={v} onChange={set} options={PERMISSIONS} />}</Hold></State>
    <State name="Nothing chosen" width={240}><Selector size="sm" label="Borrow from" placeholder="Choose a variant" value={undefined} onChange={nop} options={PERMISSIONS} /></State>
    <State name="Error" width={240}><Selector size="sm" label="Permissions" value="ask" status={{ type: "error", message: "This agent cannot ask first." }} onChange={nop} options={PERMISSIONS} /></State>
    <State name="Disabled" width={240}><Selector size="sm" label="Permissions" value="ask" isDisabled onChange={nop} options={PERMISSIONS} /></State>
  </>,
  checkbox: () => <>
    <State name="Off and on"><Row><Hold start={false}>{(v, set) => <CheckboxInput size="sm" label="Resolved" value={v} onChange={set} />}</Hold><Hold<boolean> start>{(v, set) => <CheckboxInput size="sm" label="This page only" value={v} onChange={set} />}</Hold></Row></State>
    <State name="Long label" width={280}><Hold start={false}>{(v, set) => <CheckboxInput size="sm" label="Copy .env.local into the separate copy. Agents can read these files." value={v} onChange={set} />}</Hold></State>
    <State name="Disabled"><Row><CheckboxInput size="sm" label="Off" value={false} isDisabled onChange={nop} /><CheckboxInput size="sm" label="On" value isDisabled onChange={nop} /></Row></State>
  </>,
  radio: () => <>
    <State name="Choices with descriptions" width={320}><Hold start="a">{(v, set) => <RadioList label="How agents work" size="sm" value={v} onChange={set}><RadioListItem value="a" label="Before and After" description="Agents work in a separate copy on a second server." /><RadioListItem value="b" label="In place" description="Agents edit your files directly." /></RadioList>}</Hold></State>
    <State name="One disabled" width={320}><RadioList label="How agents work" size="sm" value="b" onChange={nop}><RadioListItem value="a" label="Before and After" isDisabled description="Needs a Git project." /><RadioListItem value="b" label="In place" /></RadioList></State>
  </>,
  switch: () => <>
    <State name="Off and on"><Row><Hold start={false}>{(v, set) => <Switch size="sm" label="Edit mode" value={v} onChange={set} />}</Hold><Hold<boolean> start>{(v, set) => <Switch size="sm" label="Edit mode" value={v} onChange={set} />}</Hold></Row></State>
    <State name="Label hidden"><Hold<boolean> start>{(v, set) => <Switch size="sm" isLabelHidden label="Edit mode" value={v} onChange={set} />}</Hold></State>
    <State name="Disabled"><Row><Switch size="sm" label="Off" value={false} isDisabled onChange={nop} /><Switch size="sm" label="On" value isDisabled onChange={nop} /></Row></State>
  </>,
  popover: () => <Row>
    <State name="Popover button" note="Press it to open the settings"><Hold start="edit">{(v, set) => <Popover label="Prompt options" width={260} padding={3} content={<RadioList label="Permissions" size="sm" value={v} onChange={(x: string) => set(x)}>{PERMISSIONS.map((p) => <RadioListItem key={p.value} {...p} />)}</RadioList>}><Button size="sm" label="Prompt options">{PERMISSIONS.find((p) => p.value === v)!.label}</Button></Popover>}</Hold></State>
  </Row>,
  menu: () => <>
    <State name="Menu button" note="Press it to open the menu"><DropdownMenu button={{ label: "Send Changes", size: "sm", variant: "primary" }} menuWidth={250} items={["Copy Change Instructions", "Save Before & After Screenshots", "Copy Instructions & Save Screenshots"].map((label) => ({ label, onClick: nop }))} /></State>
    <State name="Disabled"><DropdownMenu button={{ label: "Send Changes", size: "sm", variant: "primary", isDisabled: true }} items={[{ label: "Copy", onClick: nop }]} /></State>
  </>,
  dialog: () => <State name="Dialog" note="Press the button to open it"><Hold start={false}>{(v, set) => <><Button label="Save a picture of this" onClick={() => set(true)} /><Dialog isOpen={v} onOpenChange={set} width={420} purpose="form"><DialogHeader title="Save this picture to the project?" onOpenChange={set} /><div style={{ padding: "var(--spacing-2)" }}><Text>Check that it shows nothing private.</Text></div><Row><Button variant="primary" label="Save" onClick={() => set(false)} /><Button label="Cancel" onClick={() => set(false)} /></Row></Dialog></>}</Hold></State>,
  banner: () => <>{(["info", "success", "warning", "error"] as const).map((s) => <State key={s} name={s[0].toUpperCase() + s.slice(1)} width={340}><Banner status={s} title={{ info: "Page Designer was updated", success: "Settings saved successfully.", warning: "Cannot access this page", error: "Chromo Design Error" }[s]} description={s === "success" ? undefined : "Click the extension icon in the toolbar to grant access."} /></State>)}</>,
  "empty-state": () => <>
    <State name="Compact" width={320}><EmptyState isCompact title="No comments yet" /></State>
    <State name="With a description" width={320}><EmptyState isCompact title="Nothing selected" description="Select a page or a design." /></State>
    <State name="With an icon" width={320}><EmptyState isCompact icon={<DiamondIcon size={28} />} title="Select an element" description="Hover over the page and click an element to inspect and edit it." /></State>
    <State name="With an action" width={320}><EmptyState isCompact title="No pages yet" actions={<Button size="sm" label="Add the home page" />} /></State>
  </>,
  badge: () => <State name="Variants"><Row>{(["neutral", "info", "success", "warning", "error"] as const).map((v) => <Badge key={v} variant={v} label={v} />)}</Row></State>,
  token: () => <><State name="What a prompt is about"><Row><Token size="sm" color="blue" label="Button" /><Token size="sm" label="3 edits on the page" /></Row></State><State name="Removable"><Token size="sm" label=".card" onRemove={nop} /></State></>,
  "status-dot": () => <><State name="Variants"><Row>{(["success", "warning", "error", "accent", "neutral"] as const).map((v) => <span key={v} className="fr-row"><StatusDot variant={v} label={v} />{v}</span>)}</Row></State><State name="Working"><Row><StatusDot variant="accent" label="Working" isPulsing />Working</Row></State></>,
  spinner: () => <><State name="Sizes"><Row>{(["sm", "md", "lg", "xl"] as const).map((s) => <Spinner key={s} size={s} aria-label="Loading" />)}</Row></State><State name="With a label"><Spinner size="sm" label="Looking for agents…" /></State></>,
  kbd: () => <State name="Keys"><Row>{["mod+z", "shift+enter", "escape", "tab", "alt"].map((k) => <Kbd key={k} keys={k} />)}</Row></State>,
  link: () => <State name="In a sentence" width={320}><p>You need <Link href="https://nodejs.org" target="_blank" rel="noreferrer">Node.js</Link> 20 or later.</p></State>,
  text: () => <><State name="Heading" width={320}>{([1, 2, 3] as const).map((l) => <Heading key={l} level={l}>Heading {l}</Heading>)}</State><State name="Text" width={320}><Text>Changes are reversible.</Text><br /><Text color="secondary">Your key is stored on this computer.</Text></State></>,
  collapsible: () => <><State name="Closed" width={300}><Collapsible trigger="More options"><Text>Setup command</Text></Collapsible></State><State name="Open" width={300}><Collapsible trigger="More options" defaultIsOpen><Text>Setup command</Text></Collapsible></State></>,
} satisfies Specimens;
