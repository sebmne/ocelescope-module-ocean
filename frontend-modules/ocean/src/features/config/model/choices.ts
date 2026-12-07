import { isWithin } from "../../../lib/taxonomy";
import type { AttributeSource, Draft, FlowRow } from "./draft";

/** What the log has to choose from. */
export interface Catalog {
  activities: readonly string[];
  objectCounts: ReadonlyMap<string, number>;
  /** The attributes that can be amounts, by activity. */
  amounts: ReadonlyMap<string, readonly string[]>;
  /** The object types that events are related to, by activity. */
  links: ReadonlyMap<string, ReadonlySet<string>>;
}

/** The object types that can be origins: those in the class `resource`. */
export const resourceTypes = ({ classes }: Draft, resource: string): string[] =>
  Object.keys(classes.objects)
    .filter((type) => isWithin(classes.objects[type], resource))
    .toSorted();

/** The resources that events of the activity are related to. */
export const originsFor = (
  draft: Draft,
  catalog: Catalog,
  resource: string,
  activity: string,
): string[] =>
  resourceTypes(draft, resource).filter((type) => catalog.links.get(activity)?.has(type));

/** The origin among those possible: the only one, or the chosen one. It is null for
 * a dummy object, if there is none; and undefined if it has to be chosen. */
export function originOf(
  origins: readonly string[],
  chosen: string | undefined,
): string | null | undefined {
  if (origins.length <= 1) return origins[0] ?? null;
  return chosen !== undefined && origins.includes(chosen) ? chosen : undefined;
}

const otherSources = (draft: Draft, activity: string, sourceId?: string): AttributeSource[] =>
  draft.attributes.filter((source) => source.activity === activity && source.id !== sourceId);

/** The attributes of the activity that are not taken by another source, so that
 * none is counted twice. */
export function attributesFor(
  draft: Draft,
  catalog: Catalog,
  activity: string,
  sourceId?: string,
): string[] {
  const taken = new Set(otherSources(draft, activity, sourceId).map((other) => other.attribute));
  return (catalog.amounts.get(activity) ?? []).filter((attribute) => !taken.has(attribute));
}

/** The activities with an attribute to take. */
export const activitiesFor = (draft: Draft, catalog: Catalog, sourceId?: string): string[] =>
  catalog.activities.filter(
    (activity) => attributesFor(draft, catalog, activity, sourceId).length > 0,
  );

/** The flows that events of the activity have no quantities of, in the log or from
 * another source: an event, object and flow have a single quantity. Ocelescope's
 * picker finds a flow by its name, so only names of one flow are offered. */
export function flowsFor(draft: Draft, activity: string, sourceId?: string): FlowRow[] {
  const taken = new Set(otherSources(draft, activity, sourceId).map((other) => other.flowId));
  return draft.flows.filter(
    (flow) =>
      isNameFree(draft, flow.name, flow.id) &&
      !taken.has(flow.id) &&
      !flow.saved?.activities.includes(activity),
  );
}

/** Whether the name can be that of a flow: it is no other flow's, and not empty. */
export const isNameFree = (draft: Draft, name: string, flowId?: string): boolean =>
  name.trim() !== "" &&
  !draft.flows.some((flow) => flow.id !== flowId && flow.name.trim() === name.trim());
