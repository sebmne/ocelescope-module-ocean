import { useActivities, useE2o, useEventAttributes, useObjectCounts } from "@ocelescope/api-base";
import { useMemo } from "react";
import type { Catalog } from "../model/choices";

// The type of the dummy objects the backend creates; it has no class.
const DUMMY_TYPE = "Dummy Object";
const NUMERIC: ReadonlySet<string> = new Set(["int", "float"]);

/** The version of a log that flows are generated from: an sOCEL is changed as a
 * whole, an OCEL is taken as it is filtered. */
export const versionOf = (isSocel: boolean) => (isSocel ? "original" : "filtered");

function groupBy<T, V>(
  items: readonly T[],
  keyOf: (item: T) => string,
  pick: (item: T) => V,
): Map<string, V[]> {
  const groups = new Map<string, V[]>();
  for (const item of items) {
    groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), pick(item)]);
  }
  return groups;
}

/** What the log has to choose from, once all of it is there. */
export function useCatalog(ocelId: string | undefined, isSocel: boolean) {
  const id = ocelId ?? "";
  const params = { ocel_version: versionOf(isSocel) } as const;
  const options = { query: { enabled: ocelId !== undefined } };
  const activities = useActivities(id, params, options);
  const objects = useObjectCounts(id, params, options);
  const attributes = useEventAttributes(id, params, options);
  const relations = useE2o(id, { ...params, with_qualifier: false, page_size: 1000 }, options);

  const data = useMemo((): Catalog | undefined => {
    if (!activities.data || !objects.data || !attributes.data || !relations.data) return undefined;
    // Amounts are not negative: their direction is chosen.
    const amounts = attributes.data.filter(
      ({ type, min }) => NUMERIC.has(type) && Number(min) >= 0,
    );
    const links = relations.data.response.filter(({ sum }) => sum > 0);
    return {
      activities: activities.data.toSorted(),
      objectCounts: new Map(
        Object.entries(objects.data)
          .filter(([type]) => type !== DUMMY_TYPE)
          .toSorted(([a], [b]) => a.localeCompare(b)),
      ),
      amounts: groupBy(
        amounts,
        ({ entity_type }) => entity_type,
        ({ name }) => name,
      ),
      links: new Map(
        [
          ...groupBy(
            links,
            ({ source }) => source,
            ({ target }) => target,
          ),
        ].map(([activity, types]) => [activity, new Set(types)]),
      ),
    };
  }, [activities.data, objects.data, attributes.data, relations.data]);

  const queries = [activities, objects, attributes, relations];
  const error = queries.find((query) => query.error)?.error ?? null;
  return {
    data,
    error,
    isError: error !== null,
    isPending: data === undefined && error === null,
    refetch: () => Promise.all(queries.map((query) => query.refetch())),
  };
}
