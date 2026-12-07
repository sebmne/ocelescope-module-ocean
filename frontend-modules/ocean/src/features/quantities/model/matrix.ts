import type { Cell } from "../../../api/ocean";

export interface Totals {
  consumed: number;
  produced: number;
  quantities: number;
}

export interface Matrix {
  /** By what moves through them, the largest first. */
  activities: string[];
  /** By what moves at them, the largest first, and dummies last. */
  objectTypes: string[];
  /** The cell of an object type (row) and activity (column), if there is one. */
  cells: (Cell | undefined)[][];
  byActivity: Map<string, Totals>;
  byObjectType: Map<string, Totals>;
  total: Totals;
  intervals: Set<string>;
  dummies: Set<string>;
}

const empty = (): Totals => ({ consumed: 0, produced: 0, quantities: 0 });

function add(totals: Map<string, Totals>, key: string, cell: Cell) {
  const sum = totals.get(key) ?? empty();
  totals.set(key, {
    consumed: sum.consumed + cell.consumed,
    produced: sum.produced + cell.produced,
    quantities: sum.quantities + cell.quantities,
  });
}

/** The directions in which something moves: consumed, produced, or both. */
export const directionsOf = ({ consumed, produced }: Totals): ("consumed" | "produced")[] => [
  ...(consumed < 0 ? (["consumed"] as const) : []),
  ...(produced > 0 ? (["produced"] as const) : []),
];

/** How much moves, whatever its direction. */
export const moved = ({ consumed, produced }: Totals) => produced - consumed;

/** The largest amount that moves through one of the totals; at least a tiny one,
 * so that it can divide. */
export const largest = (totals: Iterable<Totals>): number =>
  Math.max(Number.EPSILON, ...[...totals].map(moved));

/** How much of what moves is consumed and produced, as shares of `scale`. */
export const shares = ({ consumed, produced }: Totals, scale: number) => ({
  consumed: -consumed / scale,
  produced: produced / scale,
});

const byMoved = (totals: Map<string, Totals>, last: Set<string>) =>
  [...totals]
    .toSorted(
      ([a, x], [b, y]) =>
        Number(last.has(a)) - Number(last.has(b)) || moved(y) - moved(x) || a.localeCompare(b),
    )
    .map(([name]) => name);

/** The cells as a grid of object types by activities, with the sums of both. */
export function toMatrix(cells: readonly Cell[]): Matrix {
  const byActivity = new Map<string, Totals>();
  const byObjectType = new Map<string, Totals>();
  const total = new Map<string, Totals>();
  const intervals = new Set<string>();
  const dummies = new Set<string>();
  for (const cell of cells) {
    add(byActivity, cell.activity, cell);
    add(byObjectType, cell.objectType, cell);
    add(total, "", cell);
    if (cell.isInterval) intervals.add(cell.activity);
    if (cell.isDummy) dummies.add(cell.objectType);
  }
  const activities = byMoved(byActivity, intervals);
  const objectTypes = byMoved(byObjectType, dummies);
  const find = (type: string, activity: string) =>
    cells.find((cell) => cell.objectType === type && cell.activity === activity);
  return {
    activities,
    objectTypes,
    cells: objectTypes.map((type) => activities.map((activity) => find(type, activity))),
    byActivity,
    byObjectType,
    total: total.get("") ?? empty(),
    intervals,
    dummies,
  };
}
