/** A count with its thousands separated, e.g. "29,473". */
export const formatCount = (count: number): string => count.toLocaleString("en-US");

/** An amount as it is read: whole from 100 on, with two decimals from 1 on, and
 * below with three significant digits, e.g. "0.00987". */
export const formatAmount = (amount: number): string =>
  Math.abs(amount) >= 1 || amount === 0
    ? amount.toLocaleString("en-US", { maximumFractionDigits: Math.abs(amount) >= 100 ? 0 : 2 })
    : amount.toLocaleString("en-US", { maximumSignificantDigits: 3 });

/** An amount with its sign, e.g. "+2" or "−15.5". */
export const formatSigned = (amount: number): string =>
  amount === 0 ? "0" : `${amount > 0 ? "+" : "−"}${formatAmount(Math.abs(amount))}`;

/** A share from 0 to 1 as a percentage, e.g. "6%". */
export const formatShare = (share: number): string =>
  `${share > 0 && share < 0.01 ? "<1" : Math.round(share * 100)}%`;
