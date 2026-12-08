/** Amounts are in the accent blue, stronger the more moves; the direction is told
 * by its icon and sign. Orange and aqua tell consumed and produced apart only where
 * something moves both ways. */
export const AMOUNT = "var(--accent-9)";
/** The same blue, for Plotly, which reads no CSS variables: Radix blue 9. */
export const AMOUNT_HEX = "#0090ff";
export const CONSUMED = "#f47230";
export const PRODUCED = "#00b894";

/** The amount's colour at a strength from 0 to 1, over a light tint. */
export const amountTint = (strength: number) =>
  `color-mix(in srgb, ${AMOUNT} ${Math.round(8 + strength * 52)}%, transparent)`;
