import type { Period } from "../../../api/ocean";

/** The name of the series that holds all but the largest. */
export const OTHERS = "Others";

export interface TimeRow {
  /** When the period starts, or, for a level, when it ends. */
  time: string;
  series: string;
  value: number;
}

const nameOf = ({ series }: Period) => series ?? OTHERS;

/** The starts of the periods, in order. */
export const periodStarts = (periods: readonly Period[]): string[] =>
  [...new Set(periods.map(({ start }) => start))].toSorted();

/** Where the period from `start` ends: where the next starts, or as far after the
 * last as the one before lasted. */
export function periodEnd(starts: readonly string[], start: string): string {
  const index = starts.indexOf(start);
  if (index >= 0 && index + 1 < starts.length) return starts[index + 1];
  const time = Date.parse(`${start}Z`);
  const before = index > 0 ? Date.parse(`${starts[index - 1]}Z`) : time - 24 * 3600 * 1000;
  return new Date(time + (time - before)).toISOString().slice(0, 19);
}

/** What each series added up to in each period: produced minus consumed. */
export const periodRows = (periods: readonly Period[]): TimeRow[] =>
  periods.map((period) => ({
    time: period.start,
    series: nameOf(period),
    value: period.consumed + period.produced,
  }));

/** The running total of each series at the end of each period, from 0 before the
 * first. Every series has a value at every time, so lines do not break. */
export function levelRows(periods: readonly Period[]): TimeRow[] {
  const starts = periodStarts(periods);
  const series = [...new Set(periods.map(nameOf))];
  const change = new Map(
    periods.map((period) => [`${nameOf(period)}\u0000${period.start}`, period]),
  );
  return series.flatMap((name) => {
    let level = 0;
    const first = starts[0] === undefined ? [] : [{ time: starts[0], series: name, value: 0 }];
    return [
      ...first,
      ...starts.map((start) => {
        const period = change.get(`${name}\u0000${start}`);
        level += period ? period.consumed + period.produced : 0;
        return { time: periodEnd(starts, start), series: name, value: level };
      }),
    ];
  });
}
