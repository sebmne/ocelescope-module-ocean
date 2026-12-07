import type {
  ClassChanges,
  EditSocelRequest,
  FlowAddition,
  FlowDefinition,
} from "../../../api/ocean";
import { type Catalog, originOf, originsFor } from "./choices";
import type { Draft, Kind, NewFlow } from "./draft";

const definition = ({ name, type, unit }: NewFlow): FlowDefinition => ({
  name: name.trim(),
  type,
  unit,
});

export function toAddition(draft: Draft, catalog: Catalog, resource: string): FlowAddition {
  const names = new Map(draft.flows.map((flow) => [flow.id, flow.name.trim()]));
  const { csv } = draft;
  return {
    flows: draft.flows.filter((flow) => !flow.saved).map(definition),
    csv: csv && {
      content: csv.file.content,
      columns: csv.columns,
      flowNames: Object.fromEntries(
        [...csv.flows].map(([name, flowId]) => [name, names.get(flowId) ?? ""]),
      ),
      unlinked: csv.unlinked,
      inferOrigin: csv.inferOrigin,
    },
    attributes: draft.attributes.map(({ activity, attribute, direction, flowId, origin }) => ({
      activity,
      attribute,
      direction,
      flow: names.get(flowId) ?? "",
      resourceType: originOf(originsFor(draft, catalog, resource, activity), origin) ?? null,
    })),
  };
}

function changesOf({ saved, classes }: Draft, kind: Kind) {
  const before = new Map(Object.entries(saved.classes[kind]));
  const after = new Map(Object.entries(classes[kind]));
  return Object.fromEntries(
    [...new Set([...before.keys(), ...after.keys()])]
      .filter((name) => before.get(name) !== after.get(name))
      .map((name) => [name, after.get(name) ?? null]),
  );
}

/** The classes that differ from the saved ones. */
export const toClassChanges = (draft: Draft): ClassChanges => ({
  events: changesOf(draft, "events"),
  objects: changesOf(draft, "objects"),
});

/** The names of the saved flows that are no longer there. */
export function removedFlows({ saved, flows }: Draft): string[] {
  const kept = new Set(flows.map((flow) => flow.saved?.name));
  return saved.flows.map((flow) => flow.name).filter((name) => !kept.has(name));
}

export function toEdits(draft: Draft, catalog: Catalog, resource: string): EditSocelRequest {
  const changed = draft.flows.flatMap((row) => {
    if (!row.saved) return [];
    const { name, type, unit } = row.saved;
    const flow = definition(row);
    const isSame = flow.name === name && flow.type === type && flow.unit === unit;
    return isSame ? [] : [{ name, flow }];
  });
  return {
    classes: toClassChanges(draft),
    removed: removedFlows(draft),
    changed,
    added: toAddition(draft, catalog, resource),
  };
}

/** The edits without what does not matter to a check, and may not be filled in yet:
 * the types and units of flows. */
export function toCheck(draft: Draft, catalog: Catalog, resource: string): EditSocelRequest {
  const types = new Map(draft.saved.flows.map((flow) => [flow.name, flow]));
  const { changed = [], added, ...edits } = toEdits(draft, catalog, resource);
  return {
    ...edits,
    changed: changed.map(({ name, flow }) => ({
      name,
      flow: {
        name: flow.name,
        type: types.get(name)?.type ?? flow.type,
        unit: types.get(name)?.unit ?? flow.unit,
      },
    })),
    added: { ...added, flows: [] },
  };
}
