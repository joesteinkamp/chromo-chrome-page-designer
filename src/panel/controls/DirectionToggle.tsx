import { ArrowRight, ArrowDown, ArrowLeft, ArrowUp } from "../icons";
import { ToggleGroup } from "../../ds";

const DIRECTIONS = [
  { value: "row", icon: <ArrowRight size={14} />, label: "Row" },
  { value: "column", icon: <ArrowDown size={14} />, label: "Column" },
  { value: "row-reverse", icon: <ArrowLeft size={14} />, label: "Row Reverse" },
  { value: "column-reverse", icon: <ArrowUp size={14} />, label: "Column Reverse" },
];

export function DirectionToggle({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <ToggleGroup label="Direction" options={DIRECTIONS} value={value} onChange={onChange} />;
}
