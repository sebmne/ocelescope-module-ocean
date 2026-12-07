import type { Unit } from "../api/ocean";

/** How a unit is written for readers. One that is not offered is shown as it is. */
export const unitLabel = (units: readonly Unit[], symbol: string): string =>
  units.find((unit) => unit.symbol === symbol)?.label ?? symbol;
