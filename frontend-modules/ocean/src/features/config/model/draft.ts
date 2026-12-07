import type {
  Classes,
  CsvField,
  CsvForm as CsvFormat,
  Direction,
  SavedFlow,
  Socel,
  UnlinkedOrigin,
} from "../../../api/ocean";

/** What is classified: activities or object types. */
export type Kind = keyof Classes;

export interface NewFlow {
  name: string;
  type: string;
  unit: string;
}

/** A flow as it is being edited. `saved` is what the log has of it, if it is there
 * already. */
export interface FlowRow extends NewFlow {
  id: string;
  saved?: SavedFlow;
}

/** An attribute of an activity's events taken as amounts of a flow. `origin` is the
 * object type that was chosen, if there was a choice: see `originOf`. */
export interface AttributeSource {
  id: string;
  activity: string;
  attribute: string;
  flowId: string;
  direction: Direction;
  origin?: string;
}

export interface CsvFile {
  id: string;
  fileName: string;
  content: string;
  columns: readonly string[];
  /** The first rows, with a value for every column. */
  rows: readonly (readonly string[])[];
}

export type CsvColumns = Partial<Record<CsvField, string>>;

/** A CSV file with the columns of its fields, and its flows: the ids by the names
 * in the file. */
export interface CsvSource {
  file: CsvFile;
  format: CsvFormat;
  columns: CsvColumns;
  flows: ReadonlyMap<string, string>;
  unlinked: UnlinkedOrigin;
  inferOrigin: boolean;
}

/** The choices made so far, and nothing that follows from them: what can be chosen,
 * and whether a choice still fits, is worked out in `choices.ts` and `status.ts`. */
export interface Draft {
  saved: Socel;
  classes: Classes;
  flows: readonly FlowRow[];
  attributes: readonly AttributeSource[];
  csv: CsvSource | null;
  nextId: number;
}

/** A source as it is chosen: its flow is one there is, or a new one. */
export type SourceChoice = Omit<AttributeSource, "id" | "flowId"> & {
  /** The source it replaces, if any. */
  id?: string;
  flow: string | NewFlow;
};

/** A file as it is chosen: its flows are ones there are, or new ones. */
export type CsvChoice = Omit<CsvSource, "flows"> & {
  flows: ReadonlyMap<string, string | NewFlow>;
  /** The object types that become process resources with it. */
  resources: readonly string[];
};

export type DraftAction =
  | { type: "classify"; kind: Kind; name: string; path: string | null }
  | { type: "editFlow"; id: string; change: Partial<NewFlow> }
  | { type: "removeFlow"; id: string }
  | { type: "putSource"; source: SourceChoice }
  | { type: "removeSource"; id: string }
  | { type: "putCsv"; csv: CsvChoice; resource: string }
  | { type: "removeCsv" };

export function startDraft(saved: Socel): Draft {
  return {
    saved,
    classes: saved.classes,
    flows: saved.flows.map((flow, index) => ({
      id: `flow-${index}`,
      name: flow.name,
      type: flow.type,
      unit: flow.unit,
      saved: flow,
    })),
    attributes: [],
    csv: null,
    nextId: saved.flows.length,
  };
}

/** Whether a source or the file adds quantities to the flow. */
export const isUsed = ({ attributes, csv }: Draft, { id }: FlowRow): boolean =>
  attributes.some((source) => source.flowId === id) ||
  [...(csv?.flows.values() ?? [])].includes(id);

/** Every change of a draft. A new flow is there as long as something adds
 * quantities to it, so there are no flows without any. */
export function draftReducer(draft: Draft, action: DraftAction): Draft {
  switch (action.type) {
    case "classify":
      return classify(draft, action.kind, action.name, action.path);
    case "editFlow":
      return {
        ...draft,
        flows: draft.flows.map((flow) =>
          flow.id === action.id ? { ...flow, ...action.change } : flow,
        ),
      };
    case "removeFlow":
      // Only a flow nothing adds quantities to: no source is left without its flow.
      return {
        ...draft,
        flows: draft.flows.filter((flow) => flow.id !== action.id || isUsed(draft, flow)),
      };
    case "putSource":
      return withoutUnused(putSource(draft, action.source));
    case "removeSource":
      return withoutUnused({
        ...draft,
        attributes: draft.attributes.filter((source) => source.id !== action.id),
      });
    case "putCsv":
      return withoutUnused(putCsv(draft, action.csv, action.resource));
    case "removeCsv":
      return withoutUnused({ ...draft, csv: null });
  }
}

const withoutUnused = (draft: Draft): Draft => ({
  ...draft,
  flows: draft.flows.filter((flow) => flow.saved || isUsed(draft, flow)),
});

function classify(draft: Draft, kind: Kind, name: string, path: string | null): Draft {
  const others = Object.entries(draft.classes[kind]).filter(([other]) => other !== name);
  const classes = Object.fromEntries(path === null ? others : [...others, [name, path]]);
  return { ...draft, classes: { ...draft.classes, [kind]: classes } };
}

function addFlow(draft: Draft, flow: NewFlow): Draft {
  const row = { ...flow, id: `flow-${draft.nextId}` };
  return { ...draft, flows: [...draft.flows, row], nextId: draft.nextId + 1 };
}

function putSource(draft: Draft, { id, flow, ...choice }: SourceChoice): Draft {
  const target = typeof flow === "string" ? draft : addFlow(draft, flow);
  const flowId = typeof flow === "string" ? flow : `flow-${draft.nextId}`;
  if (id !== undefined) {
    const source = { ...choice, id, flowId };
    return {
      ...target,
      attributes: target.attributes.map((other) => (other.id === id ? source : other)),
    };
  }
  const source = { ...choice, id: `source-${target.nextId}`, flowId };
  return { ...target, attributes: [...target.attributes, source], nextId: target.nextId + 1 };
}

/** Takes the file, in place of the one before, with its new flows and resources. */
function putCsv(draft: Draft, { resources, flows, ...csv }: CsvChoice, resource: string): Draft {
  const ids = new Map<string, string>();
  let changed = draft;
  for (const type of resources) changed = classify(changed, "objects", type, resource);
  for (const [name, flow] of flows) {
    ids.set(name, typeof flow === "string" ? flow : `flow-${changed.nextId}`);
    if (typeof flow !== "string") changed = addFlow(changed, flow);
  }
  return { ...changed, csv: { ...csv, flows: ids } };
}
