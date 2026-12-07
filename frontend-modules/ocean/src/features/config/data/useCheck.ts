import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type CheckResult, checkSocel } from "../../../api/ocean";
import { useSettled } from "../../../hooks/useSettled";
import type { Catalog } from "../model/choices";
import type { Draft } from "../model/draft";
import { toCheck } from "../model/requests";
import { type CheckState, isCheckable } from "../model/status";
import { versionOf } from "./useCatalog";

/** The first part of the keys of checks. */
export const CHECK_KEY = "ocean-check";

/** Has the backend try the draft out whenever it changes, without saving it.
 * `latest` is the last answer, which can be of an earlier draft: it keeps what
 * follows from it in place until the next one. */
export function useCheck(
  log: { id: string; isSocel: boolean },
  draft: Draft | undefined,
  catalog: Catalog,
  resource: string,
): { check: CheckState; latest: CheckResult | undefined } {
  const isNeeded = draft !== undefined && isCheckable(draft, catalog, resource);
  const request = draft ? toCheck(draft, catalog, resource) : {};
  // The text of a file can be long: its id stands for it.
  const csv = request.added?.csv && { ...request.added.csv, content: draft?.csv?.file.id };
  const key = JSON.stringify({ ...request, added: { ...request.added, csv } });
  const isSettled = useSettled(key) === key;

  const query = useQuery({
    queryKey: [CHECK_KEY, log.id, key],
    queryFn: ({ signal }) =>
      checkSocel(log.id, request, { ocel_version: versionOf(log.isSocel) }, undefined, signal),
    enabled: isNeeded && isSettled,
    placeholderData: keepPreviousData,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: false,
  });

  const latest = query.data;
  if (!isNeeded) return { check: { status: "idle" }, latest };
  if (query.error) return { check: { status: "failed", error: query.error }, latest };
  if (!isSettled || !query.data || query.isPlaceholderData) {
    return { check: { status: "pending" }, latest };
  }
  return { check: { status: "done", result: query.data }, latest };
}
