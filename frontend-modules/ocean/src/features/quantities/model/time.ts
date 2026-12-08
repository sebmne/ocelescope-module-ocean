import type { TimeSeries } from "../../../api/ocean";

/** The name of the series that holds all but the largest. */
export const OTHERS = "Others";

/** What was consumed (negative) and produced in each period, by its index. */
export interface Moves {
  consumed: number[];
  produced: number[];
}

/** The periods by their starts, with what moved in each, in all and by series.
 * A period without quantities has 0, so that areas fall to the ground there. */
export interface Timeline {
  starts: string[];
  total: Moves;
  series: Map<string, Moves>;
}

const zeros = (length: number): Moves => ({
  consumed: Array(length).fill(0),
  produced: Array(length).fill(0),
});

export function toTimeline({ starts, periods }: TimeSeries): Timeline {
  const index = new Map(starts.map((start, position) => [start, position]));
  const total = zeros(starts.length);
  const series = new Map<string, Moves>();
  for (const { start, series: name, consumed, produced } of periods) {
    const position = index.get(start);
    if (position === undefined) continue;
    const key = name ?? OTHERS;
    const moves = series.get(key) ?? zeros(starts.length);
    moves.consumed[position] += consumed;
    moves.produced[position] += produced;
    total.consumed[position] += consumed;
    total.produced[position] += produced;
    series.set(key, moves);
  }
  return { starts: [...starts], total, series };
}

/** The directions in which something moves in any period. */
export const directionsOfMoves = ({ consumed, produced }: Moves): ("consumed" | "produced")[] => [
  ...(consumed.some((value) => value < 0) ? (["consumed"] as const) : []),
  ...(produced.some((value) => value > 0) ? (["produced"] as const) : []),
];

/** The sum of what moved, consumed (negative) and produced. */
export const sumOf = ({ consumed, produced }: Moves) =>
  [...consumed, ...produced].reduce((sum, value) => sum + value, 0);

/** The values to draw: how much moves if it moves one way, upwards; and if both,
 * produced upwards and consumed downwards. */
export function traces(
  moves: Moves,
): { direction: "Amount" | "Consumed" | "Produced"; values: number[] }[] {
  const directions = directionsOfMoves(moves);
  if (directions.length < 2) {
    return [
      {
        direction: "Amount",
        values: moves.consumed.map((consumed, index) => moves.produced[index] - consumed),
      },
    ];
  }
  return [
    { direction: "Consumed", values: moves.consumed },
    { direction: "Produced", values: moves.produced },
  ];
}

/** One scale for several: the lowest and highest value any of them draws. */
export function scaleOf(all: Iterable<Moves>): [number, number] {
  let low = 0;
  let high = 0;
  for (const moves of all) {
    for (const { values } of traces(moves)) {
      low = Math.min(low, ...values);
      high = Math.max(high, ...values);
    }
  }
  return [low, high === low ? low + 1 : high];
}

/** Where the period from `start` ends: where the next starts, or as far after the
 * last as the one before lasted. */
export function periodEnd(starts: readonly string[], start: string): string {
  const index = starts.indexOf(start);
  if (index >= 0 && index + 1 < starts.length) return starts[index + 1];
  const time = Date.parse(`${start}Z`);
  const before = index > 0 ? Date.parse(`${starts[index - 1]}Z`) : time - 24 * 3600 * 1000;
  return new Date(time + (time - before)).toISOString().slice(0, 19);
}

/** The running total at the end of each period, from 0 at the first start. */
export function levelOf({ starts, total }: Timeline): { time: string; level: number }[] {
  let level = 0;
  return [
    ...(starts[0] === undefined ? [] : [{ time: starts[0], level: 0 }]),
    ...starts.map((start, index) => {
      level += total.consumed[index] + total.produced[index];
      return { time: periodEnd(starts, start), level };
    }),
  ];
}

/** The series in the given order, then any others, and those not among the largest
 * last. */
export const ordered = (names: Iterable<string>, order: readonly string[]): string[] =>
  [...names].toSorted((a, b) => {
    const rank = (name: string) =>
      name === OTHERS ? Number.MAX_SAFE_INTEGER : order.indexOf(name) + 1 || order.length + 1;
    return rank(a) - rank(b) || a.localeCompare(b);
  });

/** Plotly's x of a point, e.g. "2026-01-01" or "2026-01-01 10:00", as a start. */
export const startOf = (starts: readonly string[], x: unknown) => {
  const time = Date.parse(`${String(x).replace(" ", "T")}Z`);
  return starts.find((start) => Date.parse(`${start}Z`) === time);
};
