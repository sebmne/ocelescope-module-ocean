import { AreaChart, LineChart } from "@ocelescope/core";
import { CalendarRangeIcon } from "lucide-react";
import type { CSSProperties } from "react";
import type { TimeSeries, TimeUnit } from "../../../api/ocean";
import {
  Badge,
  Box,
  Choice,
  Flex,
  SegmentedControl,
  Sparkline,
  Spinner,
  Text,
  TypeBadge,
} from "../../../components";
import { formatSigned } from "../../../lib/format";
import {
  directionsOfMoves,
  levelOf,
  OTHERS,
  ordered,
  periodEnd,
  scaleOf,
  startOf,
  sumOf,
  toTimeline,
  traces,
} from "../model/time";
import { AMOUNT_HEX, CONSUMED, PRODUCED } from "./colors";
import Directions from "./Directions";

export type TimeMode = "period" | "level";
export type TimeBy = "activity" | "object_type";

const UNITS: { value: TimeUnit | "auto"; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "hour", label: "Hour" },
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
];

const COLORS: Record<string, string> = {
  Amount: AMOUNT_HEX,
  Level: AMOUNT_HEX,
  Consumed: CONSUMED,
  Produced: PRODUCED,
};
const colorOf = (_scope: string, key: string) => COLORS[key];

const plain: CSSProperties = { all: "unset", cursor: "pointer", minWidth: 0, borderRadius: 6 };

interface TimeViewProps {
  series: TimeSeries | undefined;
  isLoading: boolean;
  unit: string;
  mode: TimeMode;
  by: TimeBy;
  timeUnit: TimeUnit | null;
  /** The order of the activities or object types, as in the matrix. */
  order: readonly string[];
  intervals: ReadonlySet<string>;
  dummies: ReadonlySet<string>;
  onMode: (mode: TimeMode) => void;
  onBy: (by: TimeBy) => void;
  onTimeUnit: (unit: TimeUnit | null) => void;
  onPeriod: (period: { start: string; end: string }) => void;
  onSelect: (choice: { activity?: string; objectType?: string }) => void;
}

// When the scope moves: in all, per period or as its running total, and below it
// one strip for each activity or object type, in the order of the matrix, on one
// scale and one timeline. How much is blue; where something moves both ways,
// produced is aqua above and consumed orange below.
export default function TimeView({
  series,
  isLoading,
  unit,
  mode,
  by,
  timeUnit,
  order,
  intervals,
  dummies,
  onMode,
  onBy,
  onTimeUnit,
  onPeriod,
  onSelect,
}: TimeViewProps) {
  const timeline = series && toTimeline(series);
  const starts = timeline?.starts ?? [];
  const first = starts[0];
  const last = starts.at(-1);
  const xRange = first && last ? ([first, periodEnd(starts, last)] as const) : undefined;
  const format = (value: number) => `${formatSigned(value)} ${unit}`;
  const choosePeriod = (x: unknown) => {
    const start = startOf(starts, x);
    if (start) onPeriod({ start, end: periodEnd(starts, start) });
  };

  const names = timeline ? ordered(timeline.series.keys(), order) : [];
  const yRange = timeline ? scaleOf(timeline.series.values()) : ([0, 1] as const);

  const label = (name: string) => {
    if (name === OTHERS) return <Badge color="gray">{OTHERS}</Badge>;
    const choice = by === "activity" ? { activity: name } : { objectType: name };
    return (
      <button type="button" className="ocean-cell" style={plain} onClick={() => onSelect(choice)}>
        <Flex align="center" gap="1" minWidth="0">
          {intervals.has(name) && (
            <CalendarRangeIcon size={14} aria-label="Interval" style={{ flexShrink: 0 }} />
          )}
          {dummies.has(name) ? (
            <Badge size="2" color="amber">
              {name}
            </Badge>
          ) : (
            <TypeBadge scope={by === "activity" ? "activity" : "objectType"} name={name} />
          )}
        </Flex>
      </button>
    );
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
          onValueChange={(value) => onBy(value as TimeBy)}
        >
          <SegmentedControl.Item value="activity">Activity</SegmentedControl.Item>
          <SegmentedControl.Item value="object_type">Origin type</SegmentedControl.Item>
        </SegmentedControl.Root>
        <Choice
          label="Period"
          value={timeUnit ?? "auto"}
          options={UNITS}
          onChange={(value) => onTimeUnit(value === "auto" ? null : (value as TimeUnit))}
        />
        {isLoading && <Spinner />}
      </Flex>

      {timeline && xRange && (
        // The total and the strips in one grid, so that their timelines line up.
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(120px, max-content) minmax(0, 1fr) 88px",
            alignItems: "center",
            columnGap: 8,
            rowGap: 4,
          }}
        >
          <Flex align="center" gap="2">
            <Text size="2" weight="medium">
              Total
            </Text>
            <Directions directions={directionsOfMoves(timeline.total)} />
          </Flex>
          <Box height="220px">
            {mode === "period" ? (
              <AreaChart
                rows={traces(timeline.total).flatMap(({ direction, values }) =>
                  starts.map((start, index) => ({
                    Time: start,
                    direction,
                    [unit]: values[index],
                  })),
                )}
                x="Time"
                y={unit}
                series="direction"
                colorScope="direction"
                colorOf={colorOf}
                xRange={xRange}
                onSelect={({ key }) => choosePeriod(key)}
              />
            ) : (
              <LineChart
                rows={levelOf(timeline).map(({ time, level }) => ({
                  Time: time,
                  direction: "Level",
                  [unit]: level,
                }))}
                x="Time"
                y={unit}
                series="direction"
                colorScope="direction"
                colorOf={colorOf}
                xRange={xRange}
              />
            )}
          </Box>
          <Text
            size="2"
            weight="medium"
            align="right"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {formatSigned(sumOf(timeline.total))}
          </Text>

          <div
            aria-hidden
            style={{
              gridColumn: "1 / -1",
              height: 1,
              background: "var(--gray-a5)",
              margin: "4px 0",
            }}
          />

          {names.map((name, index) => {
            const moves = timeline.series.get(name);
            if (!moves) return null;
            const isLast = index === names.length - 1;
            return (
              <div key={name} style={{ display: "contents" }}>
                <Flex align="center" gap="2" mb={isLast ? "6" : "0"}>
                  {label(name)}
                  <Directions directions={directionsOfMoves(moves)} />
                </Flex>
                <Sparkline
                  x={starts}
                  traces={traces(moves).map(({ direction, values }) => ({
                    name: direction,
                    values,
                    color: COLORS[direction],
                  }))}
                  xRange={xRange}
                  yRange={yRange}
                  showAxis={isLast}
                  height={isLast ? 76 : 36}
                  format={format}
                  onSelect={choosePeriod}
                />
                <Text
                  size="1"
                  color="gray"
                  align="right"
                  mb={isLast ? "6" : "0"}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {formatSigned(sumOf(moves))}
                </Text>
              </div>
            );
          })}
        </div>
      )}
    </Flex>
  );
}
