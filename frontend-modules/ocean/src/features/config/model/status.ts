import type { CheckResult } from "../../../api/ocean";
import { attributesFor, type Catalog, isNameFree, originOf, originsFor } from "./choices";
import type { AttributeSource, Draft, FlowRow } from "./draft";
import { toEdits } from "./requests";

/** What the backend says about the draft as it is now. */
export type CheckState =
  | { status: "idle" | "pending" }
  | { status: "failed"; error: unknown }
  | { status: "done"; result: CheckResult };

/** The fields of a flow that are not filled in correctly. */
export function flowProblems(draft: Draft, flow: FlowRow): Set<"name" | "type" | "unit"> {
  return new Set([
    ...(isNameFree(draft, flow.name, flow.id) ? [] : (["name"] as const)),
    ...(flow.type ? [] : (["type"] as const)),
    ...(flow.unit ? [] : (["unit"] as const)),
  ]);
}

/** Whether what the source takes is still there, and its origin is clear. */
export const isSourceValid = (
  draft: Draft,
  catalog: Catalog,
  resource: string,
  { id, activity, attribute, origin }: AttributeSource,
): boolean =>
  attributesFor(draft, catalog, activity, id).includes(attribute) &&
  originOf(originsFor(draft, catalog, resource, activity), origin) !== undefined;

export const hasSources = ({ attributes, csv }: Draft): boolean =>
  attributes.length > 0 || csv !== null;

/** Whether the backend can check the draft: it needs no types and units. */
export const isCheckable = (draft: Draft, catalog: Catalog, resource: string): boolean =>
  hasSources(draft) &&
  draft.attributes.every((source) => isSourceValid(draft, catalog, resource, source)) &&
  draft.flows.every((flow) => !flowProblems(draft, flow).has("name"));

function isChanged(draft: Draft, catalog: Catalog, resource: string): boolean {
  const { classes, removed = [], changed = [] } = toEdits(draft, catalog, resource);
  const classified = [
    ...Object.keys({ ...classes?.events }),
    ...Object.keys({ ...classes?.objects }),
  ];
  return hasSources(draft) || removed.length + changed.length + classified.length > 0;
}

/** Whether the draft can be saved. An OCEL needs quantities to become an sOCEL, and
 * an sOCEL needs a change, and to keep a flow. */
export function isReady(
  draft: Draft,
  catalog: Catalog,
  resource: string,
  isSocel: boolean,
  check: CheckState,
): boolean {
  const isWorthwhile = isSocel ? isChanged(draft, catalog, resource) : hasSources(draft);
  const isChecked =
    !hasSources(draft) || (check.status === "done" && check.result.issues.length === 0);
  return (
    isWorthwhile &&
    isChecked &&
    draft.flows.length > 0 &&
    draft.flows.every((flow) => flowProblems(draft, flow).size === 0) &&
    draft.attributes.every((source) => isSourceValid(draft, catalog, resource, source))
  );
}
