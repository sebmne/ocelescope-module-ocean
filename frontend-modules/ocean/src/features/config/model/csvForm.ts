import type { CsvField, CsvForm as CsvFormat, RowIssue, RowIssueKind } from "../../../api/ocean";
import { type Catalog, isNameFree } from "./choices";
import {
  type CsvChoice,
  type CsvColumns,
  type CsvFile,
  type CsvSource,
  type Draft,
  draftReducer,
  type FlowRow,
  type NewFlow,
} from "./draft";
import { isSourceValid } from "./status";

/** What was chosen for a flow in the file. Without a `flowId` it is the flow that
 * has its name; null is for a new one, of the type and unit. */
export interface FlowMatch {
  flowId?: string | null;
  type: string;
  unit: string;
}

/** A CSV file while it is matched with the log, one thing after the other. */
export interface CsvForm {
  file?: CsvFile;
  format?: CsvFormat;
  /** Of all fields, also those of the other format. */
  columns: CsvColumns;
  flows: ReadonlyMap<string, FlowMatch>;
  unlinked: CsvSource["unlinked"];
  inferOrigin: boolean;
  /** The object types that become process resources. */
  resources: readonly string[];
}

export const emptyCsvForm: CsvForm = {
  columns: {},
  flows: new Map(),
  unlinked: "link",
  inferOrigin: true,
  resources: [],
};

export const csvFormOf = ({ flows, ...source }: CsvSource): CsvForm => ({
  ...source,
  flows: new Map([...flows].map(([name, flowId]) => [name, { flowId, type: "", unit: "" }])),
  resources: [],
});

/** The fields of a format, in the order they are asked for. */
export const FIELDS: Record<CsvFormat, readonly CsvField[]> = {
  event: ["event", "object", "flow", "quantity"],
  interval: ["object", "flow", "start", "end", "quantity"],
};

export const isOptional = (format: CsvFormat, field: CsvField): boolean =>
  format === "event" && field === "object";

// What columns of a field are called, in lower case and without other signs.
const NAMES: Record<CsvField, readonly string[]> = {
  event: ["event", "eventid", "eid", "oceleid"],
  object: ["object", "objectid", "oid", "oceloid"],
  flow: ["flow", "flowid", "flowname", "socelflow"],
  quantity: ["quantity", "amount", "value", "socelquantity"],
  start: ["start", "starttime", "from"],
  end: ["end", "endtime", "to"],
};

const simplify = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** The columns that are called like a field. No name is that of two fields. */
export function suggestColumns(columns: readonly string[]): CsvColumns {
  const found: CsvColumns = {};
  for (const field of Object.keys(NAMES) as CsvField[]) {
    for (const name of NAMES[field]) {
      found[field] ??= columns.find((column) => simplify(column) === name);
    }
  }
  return found;
}

/** The format, if the columns are those of only one. */
function suggestFormat({ event, start, end }: CsvColumns): CsvFormat | undefined {
  const isInterval = start !== undefined && end !== undefined;
  if ((event !== undefined) === isInterval) return undefined;
  return isInterval ? "interval" : "event";
}

/** Keeps the format and columns if the file has them too. What was chosen for flows
 * goes by their names, so it also counts for the new file. */
export function chooseFile(form: CsvForm, file: CsvFile): CsvForm {
  const chosen = usedColumns(form);
  if (chosen.length > 0 && chosen.every((column) => file.columns.includes(column))) {
    return { ...form, file };
  }
  const columns = suggestColumns(file.columns);
  return { ...form, file, columns, format: suggestFormat(columns) };
}

/** A column is of one field only, whatever the format. */
export function chooseColumn(form: CsvForm, field: CsvField, column: string | undefined): CsvForm {
  const others = Object.entries(form.columns).filter(
    ([other, used]) => other !== field && used !== column,
  );
  return { ...form, columns: { ...Object.fromEntries(others), [field]: column } };
}

const columnsOf = ({ format, columns }: CsvForm): [CsvField, string][] =>
  (format ? FIELDS[format] : []).flatMap((field) => {
    const column = columns[field];
    return column === undefined ? [] : [[field, column] as [CsvField, string]];
  });

const usedColumns = (form: CsvForm, except?: CsvField): string[] =>
  columnsOf(form).flatMap(([field, column]) => (field === except ? [] : [column]));

/** The columns that no other field of the format has. */
export function columnsFor(form: CsvForm, field: CsvField): string[] {
  const taken = new Set(usedColumns(form, field));
  return (form.file?.columns ?? []).filter((column) => !taken.has(column));
}

/** The flows a flow in the file can be. As Ocelescope's picker finds a flow by its
 * name, only names of one flow are offered. */
export const matchesFor = (draft: Draft): FlowRow[] =>
  draft.flows.filter((flow) => isNameFree(draft, flow.name, flow.id));

/** What a flow in the file is: a flow there is, by its id, or a new one, whose type
 * and unit may be missing. Nothing if its name is that of several flows. */
export function matchOf(form: CsvForm, draft: Draft, name: string): string | NewFlow | undefined {
  const { flowId, type = "", unit = "" } = form.flows.get(name) ?? {};
  const flows = matchesFor(draft);
  const chosen = flows.find((flow) => flow.id === flowId);
  if (chosen) return chosen.id;

  const isFree = isNameFree(draft, name);
  if (flowId === null && isFree) return { name, type, unit };
  const same = flows.find((flow) => flow.name.trim() === name);
  const similar = flows.filter((flow) => simplify(flow.name) === simplify(name));
  if (same) return same.id;
  if (similar.length === 1 && simplify(name) !== "") return similar[0].id;
  return isFree ? { name, type, unit } : undefined;
}

export interface CsvProgress {
  hasFormat: boolean;
  hasColumns: boolean;
  hasFlows: boolean;
  /** The file with all that was chosen, once that is complete. */
  choice?: CsvChoice;
}

/** How far the choice is. `names` are those of the flows in the file, once they are
 * known. Each part counts only if those before do. */
export function csvProgressOf(
  form: CsvForm,
  draft: Draft,
  names: readonly string[] | undefined,
): CsvProgress {
  const { file, format, unlinked, inferOrigin, resources } = form;
  const progress = { hasFormat: false, hasColumns: false, hasFlows: false };
  if (!file || !format) return progress;
  progress.hasFormat = true;
  const columns: CsvColumns = Object.fromEntries(columnsOf(form));
  if (FIELDS[format].some((field) => !isOptional(format, field) && !columns[field])) {
    return progress;
  }
  progress.hasColumns = true;
  if (!names) return progress;

  const flows = new Map<string, string | NewFlow>();
  for (const name of names) {
    const match = matchOf(form, draft, name);
    if (match === undefined) return progress;
    if (typeof match !== "string" && !(match.type && match.unit)) return progress;
    flows.set(name, match);
  }
  progress.hasFlows = true;
  return {
    ...progress,
    choice: { file, format, columns, flows, unlinked, inferOrigin, resources },
  };
}

/** The draft as it would be with the file, to be checked. Other sources that then
 * need another choice are left out: they are asked for later, and would keep the
 * file from being checked. */
export function draftWithCsv(
  draft: Draft,
  catalog: Catalog,
  resource: string,
  csv: CsvChoice,
): Draft {
  const changed = draftReducer(draft, { type: "putCsv", csv, resource });
  return {
    ...changed,
    attributes: changed.attributes.filter((source) =>
      isSourceValid(changed, catalog, resource, source),
    ),
  };
}

/** The issues that rows of the file have. These rows are the first examples. */
export const csvIssues = (issues: readonly RowIssue[]): RowIssue[] =>
  issues.filter(({ examples }) => examples.some(({ row }) => row !== null));

/** The fields that an issue is about. */
export const AFFECTED: Record<RowIssueKind, readonly CsvField[]> = {
  missing_event: ["event"],
  unknown_event: ["event"],
  missing_object: ["object"],
  unknown_object: ["object"],
  not_a_resource: ["object"],
  missing_flow: ["flow"],
  invalid_quantity: ["quantity"],
  invalid_interval: ["start", "end"],
  repeated_interval: ["object", "flow", "start", "end"],
  duplicate_quantity: ["event", "object", "flow"],
};

/** The fields to show for issues: those they are about, and those with a value. */
export function issueFields(issues: readonly RowIssue[]): CsvField[] {
  const shown = new Set(
    issues.flatMap(({ kind, examples }) => [
      ...AFFECTED[kind],
      ...examples.flatMap(({ values }) => Object.keys(values)),
    ]),
  );
  return (Object.keys(NAMES) as CsvField[]).filter((field) => shown.has(field));
}
