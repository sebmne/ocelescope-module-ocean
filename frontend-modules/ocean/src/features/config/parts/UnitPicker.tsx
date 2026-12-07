import { OptionPicker } from "@ocelescope/core";
import { unitLabel } from "../../../lib/units";
import { useConfig } from "../ConfigContext";

interface UnitPickerProps {
  value: string;
  /** The unit the flow has in the log, which it can keep even if it is not offered. */
  saved?: string;
  invalid?: boolean;
  onChange: (unit: string) => void;
}

// Chooses a unit, in the order of the backend.
export default function UnitPicker({ value, saved, invalid = false, onChange }: UnitPickerProps) {
  const { units } = useConfig();
  const isOther = saved !== undefined && !units.some(({ symbol }) => symbol === saved);
  const offered = isOther ? [{ symbol: saved, label: saved }, ...units] : units;
  return (
    // The picker cannot be red itself.
    <div
      title={unitLabel(units, value)}
      style={{
        width: "100%",
        borderRadius: "var(--radius-2)",
        outline: invalid ? "1px solid var(--red-8)" : undefined,
      }}
    >
      <OptionPicker
        placeholder="Unit"
        counts={false}
        bars={false}
        // Options are sorted by their count, so it stands for their position.
        options={offered.map(({ symbol, label }, index) => ({
          value: symbol,
          label,
          count: offered.length - index,
        }))}
        value={value || undefined}
        // Choosing the same unit again would clear it, but there has to be one.
        onChange={(unit) => unit !== undefined && onChange(unit)}
      />
    </div>
  );
}
