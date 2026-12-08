/** What part of a flow's quantities is looked at: those of an activity, an object
 * type, and events within a period. Each is left out for all. */
export interface Scope {
  activity?: string;
  objectType?: string;
  period?: { start: string; end: string };
}

export type ScopePart = keyof Scope;

/** Narrows the scope to what was chosen, keeping the rest. */
export const narrow = (scope: Scope, change: Scope): Scope => ({ ...scope, ...change });

/** Widens the scope by leaving a part out. */
export function widen(scope: Scope, part: ScopePart): Scope {
  const next = { ...scope };
  delete next[part];
  return next;
}

/** The scope as the backend takes it. */
export const scopeParams = ({ activity, objectType, period }: Scope) => ({
  ...(activity !== undefined && { activity }),
  ...(objectType !== undefined && { objectType }),
  ...(period && { start: period.start, end: period.end }),
});
