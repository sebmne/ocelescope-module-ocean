/** What part of a flow's quantities is looked at: those of an activity, an object
 * type, an object, and events within a period. Each is left out for all. */
export interface Scope {
  activity?: string;
  objectType?: string;
  object?: string;
  period?: { start: string; end: string };
}

export type ScopePart = keyof Scope;

/** Narrows the scope; an object belongs to one type, so choosing a type lets go
 * of an object of another. */
export function narrow(scope: Scope, change: Scope): Scope {
  const next = { ...scope, ...change };
  if (change.objectType !== undefined && change.objectType !== scope.objectType) {
    delete next.object;
  }
  return next;
}

/** Widens the scope by leaving a part out. */
export function widen(scope: Scope, part: ScopePart): Scope {
  const next = { ...scope };
  delete next[part];
  return next;
}

/** The scope as the backend takes it. */
export const scopeParams = ({ activity, objectType, object, period }: Scope) => ({
  ...(activity !== undefined && { activity }),
  ...(objectType !== undefined && { objectType }),
  ...(object !== undefined && { object }),
  ...(period && { start: period.start, end: period.end }),
});
