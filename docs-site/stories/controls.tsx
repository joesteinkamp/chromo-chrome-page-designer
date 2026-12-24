import { useState } from "react";
import type { Specimens } from "../frame";
import { AlignmentGrid, ColorPicker, CornerRadiusInput, DirectionToggle, FontPicker, GradientEditor, NumberInput, SelectDropdown, SliderInput, UnitInput } from "../../src/panel/controls";
import { VarLabel } from "../../src/panel/sections/VarLabel";
import { element } from "../fixtures/data";
import "../../src/panel/panel.css";
import { MIXED_VALUE } from "../../src/shared/constants";
import { Pressed, State } from "./State";

function Hold<T>({ start, children }: { start: T; children: (v: T, set: (v: T) => void) => React.ReactNode }) { const [v, set] = useState(start); return <>{children(v, set)}</>; }
const { designTokens, pageColors } = element("button");
const WEIGHTS = ["400", "500", "600", "700"].map((v) => ({ value: v, label: { 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold" }[v]! }));

export default {
  number: () => <>
    <State name="With a label" note="Drag the label to change it" width={140}><Hold start={24}>{(v, set) => <NumberInput label="W" value={v} onChange={set} suffix="px" />}</Hold></State>
    <State name="Without a unit" width={140}><Hold start={1.5}>{(v, set) => <NumberInput label="LH" value={v} step={0.1} onChange={set} />}</Hold></State>
    <State name="With values from the page" note="Focus it to see them" width={140}><Hold start={16}>{(v, set) => <NumberInput label="G" value={v} onChange={set} suggestions={[4, 8, 12, 16, 24, 32]} />}</Hold></State>
    <State name="Mixed selection" width={140}><Hold start={NaN}>{(v, set) => <NumberInput label="W" value={v} onChange={set} />}</Hold></State>
  </>,
  unit: () => <>{[["Pixels", "24px"], ["Percent", "50%"], ["Root em", "1.5rem"], ["Keyword", "auto"], ["Mixed selection", MIXED_VALUE]].map(([n, s]) => <State key={n} name={n} width={150}><Hold start={s}>{(v, set) => <UnitInput label="W" value={v} onChange={set} />}</Hold></State>)}</>,
  slider: () => <>{[["Middle", 60], ["Lowest", 0], ["Highest", 100]].map(([n, s]) => <State key={n} name={String(n)} width={280}><Hold start={Number(s)}>{(v, set) => <SliderInput label="Opacity" value={v} min={0} max={100} suffix="%" onChange={set} />}</Hold></State>)}</>,
  "color-picker": () => <>
    <State name="Solid" note="Press the swatch to open the picker" width={280}><Hold start="#1f6b45">{(v, set) => <ColorPicker value={v} onChange={set} designTokens={designTokens} pageColors={pageColors} />}</Hold></State>
    <State name="See-through" width={280}><Hold start="rgba(31, 107, 69, 0.4)">{(v, set) => <ColorPicker value={v} onChange={set} />}</Hold></State>
    <State name="None" width={280}><Hold start="transparent">{(v, set) => <ColorPicker value={v} onChange={set} />}</Hold></State>
    <State name="Mixed selection" width={280}><Hold start={MIXED_VALUE}>{(v, set) => <ColorPicker value={v} onChange={set} />}</Hold></State>
  </>,
  gradient: () => <>
    <State name="Linear, two stops" width={300}><Hold start="linear-gradient(120deg, #dcebd9 0%, #f3e6c8 100%)">{(v, set) => <GradientEditor value={v} onChange={set} designTokens={designTokens} pageColors={pageColors} />}</Hold></State>
    <State name="Linear, three stops" width={300}><Hold start="linear-gradient(90deg, #12402a 0%, #1f6b45 40%, #e8b64c 100%)">{(v, set) => <GradientEditor value={v} onChange={set} />}</Hold></State>
    <State name="Radial" width={300}><Hold start="radial-gradient(circle, #f3e6c8 0%, #1f6b45 100%)">{(v, set) => <GradientEditor value={v} onChange={set} />}</Hold></State>
  </>,
  font: () => <><State name="Font from the page" width={280}><Hold start={'Georgia, "Times New Roman", serif'}>{(v, set) => <FontPicker value={v} onChange={set} />}</Hold></State><State name="Mixed selection" width={280}><Hold start={MIXED_VALUE}>{(v, set) => <FontPicker value={v} onChange={set} />}</Hold></State></>,
  select: () => <><State name="With a label" width={280}><Hold start="700">{(v, set) => <SelectDropdown label="Weight" value={v} options={WEIGHTS} onChange={set} />}</Hold></State><State name="Label hidden" width={280}><Hold start="400">{(v, set) => <SelectDropdown label="Weight" isLabelHidden value={v} options={WEIGHTS} onChange={set} />}</Hold></State><State name="A value that is not in the list" width={280}><Hold start="350">{(v, set) => <SelectDropdown label="Weight" value={v} options={WEIGHTS} onChange={set} />}</Hold></State></>,
  alignment: () => <>{[["Top left", "flex-start", "flex-start"], ["Middle", "center", "center"], ["Not set", "normal", "normal"], ["Space between", "space-between", "center"]].map(([n, j, a]) => <State key={n} name={n}><Hold start={[j, a]}>{([jc, ai], set) => <AlignmentGrid justifyContent={jc} alignItems={ai} onChange={(x, y) => set([x, y])} />}</Hold></State>)}</>,
  direction: () => <>{["row", "column", "row-reverse"].map((d) => <State key={d} name={{ row: "Across", column: "Down", "row-reverse": "Across, reversed" }[d]!} width={160}><Hold start={d}>{(v, set) => <DirectionToggle value={v} onChange={set} />}</Hold></State>)}</>,
  radius: () => <><State name="All the same" width={280}><Hold<[string, string, string, string]> start={["14px", "14px", "14px", "14px"]}>{(v, set) => <CornerRadiusInput values={v} onChange={set} pageValues={[6, 14, 24]} />}</Hold></State><State name="Different corners" note="Starts linked, so it shows only the first corner" width={280}><Hold<[string, string, string, string]> start={["14px", "14px", "0px", "0px"]}>{(v, set) => <CornerRadiusInput values={v} onChange={set} />}</Hold></State><State name="Corners unlinked" width={280}><Pressed name="Link corners"><Hold<[string, string, string, string]> start={["14px", "14px", "0px", "0px"]}>{(v, set) => <CornerRadiusInput values={v} onChange={set} />}</Hold></Pressed></State></>,
  "var-label": () => <State name="Value comes from a variable" width={200}><VarLabel authoredStyles={{ color: "var(--leaf-dark)" }} property="color" /></State>,
} satisfies Specimens;
