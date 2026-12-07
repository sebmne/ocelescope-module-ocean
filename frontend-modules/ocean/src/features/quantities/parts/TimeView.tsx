import { BarChart, LineChart } from "@ocelescope/core";
import type { GetQuantityTimeBy, TimeSeries, TimeUnit } from "../../../api/ocean";
import { Box, Flex, SegmentedControl, Spinner } from "../../../components";
import { levelRows, periodEnd, periodRows, periodStarts } from "../model/time";

export type TimeMode = "period" | "level";

const UNITS: { value: TimeUnit | "auto"; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "hour", label: "Hour" },
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
];

const SERIES: { value: GetQuantityTimeBy; label: string }[] = [
  { value: "activity", label: "Activity" },
  { value: "object_type", label: "Origin type" },
  { value: "object", label: "Origin" },
];

const COLOR_SCOPES: Record<GetQuantityTimeBy, string | undefined> = {
  activity: "activity",
  object_type: "objectType",
  object: undefined,
};

interface TimeViewProps {
  series: TimeSeries | undefined;
  isLoading: boolean;
  unit: string;
  mode: TimeMode;
  by: GetQuantityTimeBy;
  timeUnit: TimeUnit | null;
  onMode: (mode: TimeMode) => void;
  onBy: (by: GetQuantityTimeBy) => void;
  onTimeUnit: (unit: TimeUnit | null) => void;
  onPeriod: (period: { start: string; end: string }) => void;
}

/** Plotly's x of a bar, e.g. "2026-01-01" or "2026-01-01 10:00", as a start. */
const startOf = (starts: readonly string[], x: unknown) => {
  const time = Date.parse(`${String(x).replace(" ", "T")}Z`);
  return starts.find((start) => Date.parse(`${start}Z`) === time);
};

// What the scope moved per period, or how it added up, by activity or origin.
export default function TimeView({
  series,
  isLoading,
  unit,
  mode,
  by,
  timeUnit,
  onMode,
  onBy,
  onTimeUnit,
  onPeriod,
}: TimeViewProps) {
  const periods = series?.periods ?? [];
  const starts = periodStarts(periods);
  const range =
    starts.length > 0
      ? ([starts[0], periodEnd(starts, starts[starts.length - 1])] as const)
      : undefined;
  // A fixed range: a single period would zoom the axis down to its instant.
  const common = {
    x: "Time",
    y: unit,
    series: "series",
    // With one series, a core chart colours every bar by its label, here its period.
    colorScope:
      new Set(periods.map(({ series: name }) => name)).size > 1 ? COLOR_SCOPES[by] : undefined,
    xRange: range,
  };
  return (
    <Flex direction="column" gap="3">
      <Flex gap="3" wrap="wrap" align="center">
        <SegmentedControl.Root
          aria-label="View"
          value={mode}
          onValueChange={(value) => onMode(value as TimeMode)}
        >
          <SegmentedControl.Item value="period">Per period</SegmentedControl.Item>
          <SegmentedControl.Item value="level">Level</SegmentedControl.Item>
        </SegmentedControl.Root>
        <SegmentedControl.Root
          aria-label="By"
          value={by}
          onValueChange={(value) => onBy(value as GetQuantityTimeBy)}
        >
          {SERIES.map(({ value, label }) => (
            <SegmentedControl.Item key={value} value={value}>
              {label}
            </SegmentedControl.Item>
          ))}
        </SegmentedControl.Root>
        <SegmentedControl.Root
          aria-label="Period"
          value={timeUnit ?? "auto"}
          onValueChange={(value) => onTimeUnit(value === "auto" ? null : (value as TimeUnit))}
        >
          {UNITS.map(({ value, label }) => (
            <SegmentedControl.Item key={value} value={value}>
              {label}
            </SegmentedControl.Item>
          ))}
        </SegmentedControl.Root>
        {isLoading && <Spinner />}
      </Flex>
      <Box height="340px">
        {mode === "period" ? (
          <BarChart
            {...common}
            rows={periodRows(periods).map(({ time, series: name, value }) => ({
              Time: time,
              series: name,
              [unit]: value,
            }))}
            stacked
            onSelect={({ key }) => {
              const start = startOf(starts, key);
              if (start) onPeriod({ start, end: periodEnd(starts, start) });
            }}
          />
        ) : (
          <LineChart
            {...common}
            rows={levelRows(periods).map(({ time, series: name, value }) => ({
              Time: time,
              series: name,
              [unit]: value,
            }))}
          />
        )}
      </Box>
    </Flex>
  );
}
