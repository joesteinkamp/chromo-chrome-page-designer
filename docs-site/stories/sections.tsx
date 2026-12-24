import { useState } from "react";
import type { Specimens } from "../frame";
import * as S from "../../src/panel/sections";
import { TypographyTab } from "../../src/panel/components/TypographyTab";
import type { ElementData } from "../../src/shared/types";
import { element, reactInfo } from "../fixtures/data";
import "../../src/panel/panel.css";
import { MIXED_VALUE } from "../../src/shared/constants";
import { Pressed, State } from "./State";

interface Live { data: ElementData; computedStyles: Record<string, string>; authoredStyles: Record<string, string>; onStyleChange: (p: string, v: string) => void }
type From = Parameters<typeof element>[0];
/** A section whose edits stick, as they do in the panel. */
function Try({ name, note, from, styles = {}, authored = {}, children }: { name: string; note?: string; from: From; styles?: Record<string, string>; authored?: Record<string, string>; children: (l: Live) => React.ReactNode }) {
  const [data] = useState(() => element(from));
  const [c, setC] = useState({ ...data.computedStyles, ...styles });
  const [a, setA] = useState({ ...data.authoredStyles, ...styles, ...authored });
  const onStyleChange = (p: string, v: string) => { setC((o) => ({ ...o, [p]: v })); setA((o) => ({ ...o, [p]: v })); };
  return <State panel name={name} note={note} width={320}>{children({ data, computedStyles: c, authoredStyles: a, onStyleChange })}</State>;
}
const sides = (p: string, v: string, end = "") => Object.fromEntries(["top", "right", "bottom", "left"].map((s) => [`${p}-${s}${end}`, v]));
const corners = (...v: string[]) => Object.fromEntries(["top-left", "top-right", "bottom-right", "bottom-left"].map((s, i) => [`border-${s}-radius`, v[i] ?? v[0]]));

const Dimensions = (l: Live) => <S.DimensionsSection {...l} rect={l.data.rect} selector={l.data.selector} onStyleBatch={(b) => b.forEach((x) => l.onStyleChange(x.property, x.value))} />;
const Position = (l: Live) => <S.PositionSection {...l} rect={l.data.rect} parentRect={l.data.parentLayout!.rect} />;
const Spacing = (l: Live) => <S.SpacingSection {...l} pageValues={l.data.pageValues.spacing} />;
const Layout = (l: Live) => <S.AutoLayoutSection {...l} onRemoveLayout={() => l.onStyleChange("display", "block")} pageValues={l.data.pageValues.spacing} />;
const Type = (l: Live) => <TypographyTab {...l} />;
const Fill = (l: Live) => <S.FillSection {...l} designTokens={l.data.designTokens} pageColors={l.data.pageColors} />;
const Stroke = (l: Live) => <S.StrokeSection {...l} designTokens={l.data.designTokens} pageColors={l.data.pageColors} pageStrokeWidths={l.data.pageValues.strokeWidth} />;
const Corners = (l: Live) => <S.CornerRadiusSection {...l} pageValues={l.data.pageValues.radius} />;
const Shadow = (l: Live) => <S.ShadowSection {...l} />;
const Opacity = (l: Live) => <S.OpacitySection {...l} />;
const Blur = (l: Live) => <S.BlurSection {...l} />;

export default {
  component: () => <>
    <State panel name="With props" width={320}><S.ComponentSection componentInfo={reactInfo} /></State>
    <State panel name="Without props" note="Draws nothing" width={320}><S.ComponentSection componentInfo={{ ...reactInfo, framework: "vue", componentName: "PriceTag", componentHierarchy: ["App", "PriceTag"], props: [], sourceFile: null, sourceLine: null }} /></State>
  </>,
  presets: () => <><Try name="Closed" from="button">{(l) => <S.StylePresetsSection {...l} />}</Try><Try name="Open" from="button">{(l) => <Pressed name="Styles"><S.StylePresetsSection {...l} /></Pressed>}</Try></>,
  dimensions: () => <><Try name="Heading" from="heading">{Dimensions}</Try><Try name="Fixed size" from="image" styles={{ width: "280px", height: "280px" }}>{Dimensions}</Try><Try name="Mixed selection" from="card" styles={{ width: MIXED_VALUE, height: MIXED_VALUE }}>{Dimensions}</Try></>,
  position: () => <><Try name="Absolute" from="sticker">{Position}</Try><Try name="Static" from="card">{Position}</Try></>,
  spacing: () => <>
    <Try name="Same on every side" from="card" styles={sides("padding", "20px")}>{Spacing}</Try>
    <Try name="Across and down" from="button">{Spacing}</Try>
    <Try name="Each side" from="card" styles={{ "padding-top": "8px", "padding-right": "16px", "padding-bottom": "24px", "padding-left": "32px", "margin-top": "12px" }}>{Spacing}</Try>
    <Try name="None" from="heading" styles={{ ...sides("padding", "0px"), ...sides("margin", "0px") }}>{Spacing}</Try>
  </>,
  layout: () => <>
    <Try name="None" note="Plus adds it" from="card">{Layout}</Try>
    <Try name="Row" from="hero">{Layout}</Try>
    <Try name="Column" from="hero" styles={{ "flex-direction": "column", "align-items": "stretch" }}>{Layout}</Try>
    <Try name="Grid" from="grid">{Layout}</Try>
  </>,
  typography: () => <><Try name="Heading" from="heading">{Type}</Try><Try name="Paragraph, centered" from="paragraph" styles={{ "text-align": "center", "text-transform": "uppercase" }}>{Type}</Try><Try name="Mixed selection" from="heading" styles={{ "font-size": MIXED_VALUE, "font-family": MIXED_VALUE, "font-weight": MIXED_VALUE, color: MIXED_VALUE }}>{Type}</Try></>,
  fill: () => <>
    <Try name="None" note="Plus adds it" from="heading">{Fill}</Try>
    <Try name="Solid" from="card">{Fill}</Try>
    <Try name="From a variable" from="button" authored={{ "background-color": "var(--leaf)" }}>{Fill}</Try>
    <Try name="Gradient" from="hero">{Fill}</Try>
    <Try name="On an image" note="Has no effect there" from="image">{(l) => <S.FillSection {...l} disabled />}</Try>
    <Try name="On an SVG" from="image" styles={{ fill: "rgb(31, 107, 69)" }}>{(l) => <S.FillSection {...l} isSvg />}</Try>
  </>,
  stroke: () => <>
    <Try name="None" note="Plus adds it" from="heading">{Stroke}</Try>
    <Try name="Same on every side" from="button">{Stroke}</Try>
    <Try name="One side" from="button" styles={{ "border-top-width": "0px", "border-right-width": "0px", "border-left-width": "0px", "border-bottom-width": "2px" }}>{Stroke}</Try>
  </>,
  corners: () => <><Try name="Square" from="heading">{Corners}</Try><Try name="Rounded" from="card">{Corners}</Try><Try name="Different corners" from="card" styles={corners("14px", "14px", "0px", "0px")}>{Corners}</Try></>,
  shadow: () => <><Try name="None" note="Plus adds it" from="button">{Shadow}</Try><Try name="Drop shadow" from="card">{Shadow}</Try><Try name="Inner shadow" from="card" styles={{ "box-shadow": "rgba(0, 0, 0, 0.3) 0px 2px 6px 0px inset" }}>{Shadow}</Try><Try name="On inline text" note="Has no effect there" from="heading">{(l) => <S.ShadowSection {...l} disabled />}</Try></>,
  opacity: () => <><Try name="Full" from="card">{Opacity}</Try><Try name="Faded" from="card" styles={{ opacity: "0.45" }}>{Opacity}</Try><Try name="Blended" from="card" styles={{ opacity: "0.8", "mix-blend-mode": "multiply" }}>{Opacity}</Try></>,
  blur: () => <><Try name="None" note="Plus adds it" from="card">{Blur}</Try><Try name="Layer blur" from="card" styles={{ filter: "blur(4px)" }}>{Blur}</Try><Try name="Background blur" from="card" styles={{ "backdrop-filter": "blur(12px)" }}>{Blur}</Try></>,
  sources: () => <State panel name="Where styles come from" width={320}><Pressed name="Style sources"><S.StyleSourcesSection styleSources={{ ...element("button").styleSources!, color: { selector: "", sheet: null, important: false, inline: true }, "font-size": { selector: ".btn-small", sheet: "site.css", important: true } }} /></Pressed></State>,
} satisfies Specimens;
