import assert from "node:assert/strict";
import { test } from "node:test";
import type { CheckResult, RowIssue, SavedFlow, Socel } from "../src/api/ocean";
import {
  activitiesFor,
  attributesFor,
  type Catalog,
  flowsFor,
  originOf,
  originsFor,
} from "../src/features/config/model/choices";
import {
  type CsvForm,
  chooseColumn,
  chooseFile,
  columnsFor,
  csvFormOf,
  csvIssues,
  csvProgressOf,
  draftWithCsv,
  emptyCsvForm,
  issueFields,
  matchOf,
  suggestColumns,
} from "../src/features/config/model/csvForm";
import {
  type CsvChoice,
  type Draft,
  type DraftAction,
  draftReducer,
  type SourceChoice,
  startDraft,
} from "../src/features/config/model/draft";
import { toAddition, toCheck, toEdits } from "../src/features/config/model/requests";
import {
  chooseActivity,
  chooseAttribute,
  emptyForm,
  formOf,
  progressOf,
} from "../src/features/config/model/sourceForm";
import {
  type CheckState,
  flowProblems,
  isCheckable,
  isReady,
  isSourceValid,
} from "../src/features/config/model/status";

// Driving is related to trucks, lifting to forklifts and vessels, packing to parts.
const CATALOG: Catalog = {
  activities: ["drive", "lift", "pack", "sign"],
  objectCounts: new Map(),
  amounts: new Map([
    ["drive", ["co2", "diesel"]],
    ["lift", ["power"]],
    ["pack", ["film"]],
  ]),
  links: new Map([
    ["drive", new Set(["truck", "part"])],
    ["lift", new Set(["forklift", "vessel", "part"])],
    ["pack", new Set(["part"])],
  ]),
};
const CLASSES = {
  events: {},
  objects: { truck: "pr", forklift: "pr.mobile", vessel: "pr", part: "hu" },
};
const FUEL = { name: "fuel", type: "energy.fuel", unit: "l" };
const OIL: SavedFlow = {
  name: "oil",
  type: "energy",
  unit: "l",
  quantities: 3,
  activities: ["drive"],
};
const PASSED: CheckState = {
  status: "done",
  result: { rows: 1, issues: [], origins: [], csv: null } satisfies CheckResult,
};

const start = (saved: Partial<Socel> = {}) => startDraft({ classes: CLASSES, flows: [], ...saved });
const apply = (draft: Draft, ...actions: DraftAction[]) => actions.reduce(draftReducer, draft);
const put = (change: Partial<SourceChoice> = {}): DraftAction => ({
  type: "putSource",
  source: {
    activity: "drive",
    attribute: "diesel",
    direction: "consumed",
    flow: FUEL,
    origin: undefined,
    ...change,
  },
});
const HEADER = ["event", "object", "flow", "quantity"];
const fileOf = (columns: readonly string[] = HEADER) => ({
  id: columns.join(),
  fileName: "f.csv",
  content: "long",
  columns,
  rows: [],
});
/** A file with flows: ids of those there are, or the names of new ones. */
const csv = (
  flows: Record<string, string | null>,
  change: Partial<CsvChoice> = {},
): DraftAction => ({
  type: "putCsv",
  resource: "pr",
  csv: {
    file: fileOf(),
    format: "event",
    columns: { event: "event", flow: "flow", quantity: "quantity" },
    flows: new Map(
      Object.entries(flows).map(([name, id]) => [
        name,
        id ?? { name, type: "energy", unit: "kWh" },
      ]),
    ),
    unlinked: "link",
    inferOrigin: true,
    resources: [],
    ...change,
  },
});
const classify = (name: string, path: string | null): DraftAction => ({
  type: "classify",
  kind: "objects",
  name,
  path,
});
const names = (draft: Draft) => draft.flows.map((flow) => flow.name);
const ready = (draft: Draft, isSocel = false, check = PASSED) =>
  isReady(draft, CATALOG, "pr", isSocel, check);

test("only resources that the activity's events are related to can be origins", () => {
  const origins = (activity: string) => originsFor(start(), CATALOG, "pr", activity);
  assert.deepEqual(origins("drive"), ["truck"]);
  assert.deepEqual(origins("lift"), ["forklift", "vessel"]);
  assert.deepEqual(origins("pack"), []);
  assert.deepEqual(origins("sign"), []);
});

test("an origin is only chosen where there is a choice", () => {
  assert.equal(originOf([], "truck"), null);
  assert.equal(originOf(["truck"], "forklift"), "truck");
  assert.equal(originOf(["forklift", "vessel"], undefined), undefined);
  assert.equal(originOf(["forklift", "vessel"], "vessel"), "vessel");
  assert.equal(originOf(["forklift", "vessel"], "truck"), undefined);
});

test("changed classes change the origin, and ask for it if it is no longer clear", () => {
  const lift = put({ activity: "lift", attribute: "power", origin: "vessel" });
  const origin = (draft: Draft) => toAddition(draft, CATALOG, "pr").attributes?.[0].resourceType;
  const draft = apply(start(), lift);
  assert.equal(origin(draft), "vessel");

  // Only the forklift is left; then nothing; then the first choice counts again.
  const one = apply(draft, classify("vessel", "hu"));
  assert.equal(origin(one), "forklift");
  assert.equal(origin(apply(one, classify("forklift", null))), null);
  assert.equal(origin(apply(one, classify("vessel", "pr"))), "vessel");
});

test("a second possible origin has to be chosen, though the first was clear", () => {
  const only = apply(start(), classify("vessel", null));
  const form = {
    ...emptyForm,
    activity: "lift",
    attribute: "power",
    direction: "consumed" as const,
    newFlow: FUEL,
  };
  const { source } = progressOf(form, only, CATALOG, "pr");
  assert.ok(source);
  const draft = apply(only, { type: "putSource", source });
  assert.ok(isSourceValid(draft, CATALOG, "pr", draft.attributes[0]));

  const both = apply(draft, classify("vessel", "pr"));
  assert.ok(!isSourceValid(both, CATALOG, "pr", both.attributes[0]));
  assert.ok(!ready(both));
});

test("an attribute is offered once per activity, and activities while they have some", () => {
  assert.deepEqual(activitiesFor(start(), CATALOG), ["drive", "lift", "pack"]);
  const draft = apply(start(), put(), put({ activity: "pack", attribute: "film" }));
  assert.deepEqual(attributesFor(draft, CATALOG, "drive"), ["co2"]);
  assert.deepEqual(activitiesFor(draft, CATALOG), ["drive", "lift"]);
  // A source that is edited keeps its own.
  const { id } = draft.attributes[0];
  assert.deepEqual(attributesFor(draft, CATALOG, "drive", id), ["co2", "diesel"]);
});

test("an activity is not offered flows it has quantities of already", () => {
  const draft = apply(start({ flows: [OIL] }), put());
  const offered = (activity: string, id?: string) =>
    flowsFor(draft, activity, id).map((flow) => flow.name);
  assert.deepEqual(offered("drive"), []);
  assert.deepEqual(offered("lift"), ["oil", "fuel"]);
  assert.deepEqual(offered("drive", draft.attributes[0].id), ["fuel"]);
});

test("flows that cannot be told apart by their name are not offered", () => {
  const draft = apply(start({ flows: [OIL] }), put(), {
    type: "editFlow",
    id: "flow-0",
    change: { name: " fuel " },
  });
  assert.deepEqual(flowsFor(draft, "pack"), []);
  assert.deepEqual([...flowProblems(draft, draft.flows[0])], ["name"]);
});

test("a new flow comes with its first source, and goes with its last", () => {
  const draft = apply(start(), put());
  const [flow] = draft.flows;
  const shared = apply(draft, put({ activity: "pack", attribute: "film", flow: flow.id }));
  assert.deepEqual(names(shared), ["fuel"]);

  const [first, second] = shared.attributes;
  const one = apply(shared, { type: "removeSource", id: first.id });
  assert.deepEqual(names(one), ["fuel"]);
  assert.deepEqual(names(apply(one, { type: "removeSource", id: second.id })), []);
});

test("another flow for a source replaces the new one it had", () => {
  const draft = apply(start({ flows: [OIL] }), put({ activity: "pack", attribute: "film" }));
  const { id } = draft.attributes[0];
  const changed = apply(
    draft,
    put({ id, activity: "pack", attribute: "film", flow: draft.flows[0].id }),
  );
  assert.deepEqual(names(changed), ["oil"]);
  assert.equal(changed.attributes.length, 1);
  assert.equal(changed.attributes[0].id, id);
});

test("a saved flow can be removed only while nothing adds quantities to it", () => {
  const draft = start({ flows: [OIL] });
  const remove: DraftAction = { type: "removeFlow", id: "flow-0" };
  const used = apply(draft, put({ activity: "pack", attribute: "film", flow: "flow-0" }));
  assert.deepEqual(names(apply(used, remove)), ["oil"]);
  assert.deepEqual(names(apply(draft, csv({ Oil: "flow-0" }), remove)), ["oil"]);
  assert.deepEqual(toEdits(apply(draft, remove), CATALOG, "pr").removed, ["oil"]);
});

test("a file brings its new flows along, and takes them away with it", () => {
  const draft = apply(start({ flows: [OIL] }), csv({ Oil: "flow-0", grease: null }));
  assert.deepEqual(names(draft), ["oil", "grease"]);
  assert.deepEqual(
    [...(draft.csv?.flows ?? [])],
    [
      ["Oil", "flow-0"],
      ["grease", "flow-1"],
    ],
  );
  const replaced = apply(draft, csv({ grease: "flow-1", water: null }));
  assert.deepEqual(names(replaced), ["oil", "grease", "water"]);
  assert.deepEqual(names(apply(replaced, csv({ water: "flow-2" }))), ["oil", "water"]);

  const removed = apply(replaced, { type: "removeCsv" });
  assert.deepEqual(names(removed), ["oil"]);
  assert.equal(removed.csv, null);
});

test("a flow a file shares with an attribute stays with the attribute", () => {
  const draft = apply(start(), put());
  const shared = apply(draft, csv({ Diesel: draft.flows[0].id }));
  assert.deepEqual(names(shared), ["fuel"]);
  assert.deepEqual(names(apply(shared, { type: "removeCsv" })), ["fuel"]);
});

test("a flow of a file can be renamed, and the file follows", () => {
  const draft = apply(start(), csv({ Strom: null }), {
    type: "editFlow",
    id: "flow-0",
    change: { name: " power " },
  });
  const added = toAddition(draft, CATALOG, "pr");
  assert.deepEqual(added.csv?.flowNames, { Strom: "power" });
  assert.deepEqual(added.csv?.columns, { event: "event", flow: "flow", quantity: "quantity" });
});

test("columns that are called like a field are suggested, with the only format", () => {
  assert.deepEqual(suggestColumns(["note", "Event ID", "ocel:oid", "FLOW", "Amount", "value"]), {
    event: "Event ID",
    object: "ocel:oid",
    flow: "FLOW",
    quantity: "Amount",
    start: undefined,
    end: undefined,
  });
  const format = (...columns: string[]) => chooseFile(emptyCsvForm, fileOf(columns)).format;
  assert.equal(format("event"), "event");
  assert.equal(format("event", "start"), "event");
  assert.equal(format("Start time", "end"), "interval");
  assert.equal(format("event", "start", "end"), undefined);
  assert.equal(format("id", "Menge"), undefined);
});

test("a column is of one field, and only offered to it", () => {
  let form: CsvForm = { ...chooseFile(emptyCsvForm, fileOf(["id", "event", "x"])) };
  assert.deepEqual(columnsFor(form, "event"), ["id", "event", "x"]);
  assert.deepEqual(columnsFor(form, "flow"), ["id", "x"]);
  // The event column counts only where events do, and is taken over from there.
  form = { ...form, format: "interval" };
  assert.deepEqual(columnsFor(form, "start"), ["id", "event", "x"]);
  form = chooseColumn(form, "start", "event");
  assert.equal(form.columns.start, "event");
  assert.equal(form.columns.event, undefined);
  assert.deepEqual(columnsFor(form, "end"), ["id", "x"]);
  assert.equal(chooseColumn(form, "start", undefined).columns.start, undefined);
});

test("another file keeps the choices that fit it", () => {
  const columns = ["ID", "flow", "quantity"];
  let form = chooseFile(emptyCsvForm, fileOf(columns));
  form = chooseColumn({ ...form, format: "event" }, "event", "ID");
  form = { ...form, flows: new Map([["a", { flowId: null, type: "energy", unit: "J" }]]) };

  const same = chooseFile(form, fileOf([...columns, "note"]));
  assert.equal(same.columns.event, "ID");
  const other = chooseFile(form, fileOf(["start", "end", "flow"]));
  assert.equal(other.format, "interval");
  assert.equal(other.columns.event, undefined);
  assert.equal(other.flows, form.flows);
});

test("a flow in a file is the one of its name, the chosen one, or new", () => {
  const draft = start({ flows: [OIL, { ...OIL, name: "Used oil" }] });
  const match = (name: string, flowId?: string | null) =>
    matchOf(
      { ...emptyCsvForm, flows: new Map([[name, { flowId, type: "energy", unit: "l" }]]) },
      draft,
      name,
    );
  assert.equal(match("oil"), "flow-0");
  assert.equal(match("used_oil"), "flow-1");
  assert.equal(match("oil", "flow-1"), "flow-1");
  assert.deepEqual(match("used_oil", null), { name: "used_oil", type: "energy", unit: "l" });
  // A new flow needs a name of its own, and a chosen one that is gone does not count.
  assert.equal(match("oil", null), "flow-0");
  assert.deepEqual(match("water", "flow-9"), { name: "water", type: "energy", unit: "l" });
  // Names without letters are not alike.
  assert.equal(typeof matchOf(emptyCsvForm, draft, "--"), "object");
  // Nothing that objects have by themselves is a choice.
  assert.deepEqual(matchOf(emptyCsvForm, draft, "constructor"), {
    name: "constructor",
    type: "",
    unit: "",
  });

  const twice = apply(draft, { type: "editFlow", id: "flow-1", change: { name: "oil" } });
  assert.equal(matchOf(emptyCsvForm, twice, "oil"), undefined);
});

test("a file is matched step by step, each with what fits those before", () => {
  const draft = start({ flows: [OIL] });
  assert.ok(!csvProgressOf(emptyCsvForm, draft, undefined).hasFormat);
  let form = chooseFile(emptyCsvForm, fileOf(["event", "Art", "quantity"]));
  assert.ok(csvProgressOf(form, draft, undefined).hasFormat);
  assert.ok(!csvProgressOf(form, draft, ["oil"]).hasColumns);
  // The object can be left out.
  form = chooseColumn(form, "flow", "Art");
  assert.ok(csvProgressOf(form, draft, undefined).hasColumns);
  assert.ok(!csvProgressOf(form, draft, undefined).hasFlows);
  assert.ok(!csvProgressOf({ ...form, format: "interval" }, draft, ["oil"]).hasColumns);

  const { choice } = csvProgressOf(form, draft, ["oil"]);
  assert.deepEqual(choice?.columns, { event: "event", flow: "Art", quantity: "quantity" });
  assert.deepEqual([...(choice?.flows ?? [])], [["oil", "flow-0"]]);

  // A new flow needs a type and a unit.
  assert.ok(!csvProgressOf(form, draft, ["oil", "water"]).hasFlows);
  form = { ...form, flows: new Map([["water", { type: "material", unit: "l" }]]) };
  assert.ok(csvProgressOf(form, draft, ["oil", "water"]).choice);
});

test("only the columns of the format are used", () => {
  const form = chooseFile(emptyCsvForm, fileOf([...HEADER, "start", "end"]));
  const { choice } = csvProgressOf({ ...form, format: "event" }, start(), []);
  assert.deepEqual(Object.keys(choice?.columns ?? {}), HEADER);
});

test("a file that is edited is complete as it is", () => {
  const draft = apply(start({ flows: [OIL] }), csv({ Oil: "flow-0", grease: null }));
  assert.ok(draft.csv);
  const { choice } = csvProgressOf(csvFormOf(draft.csv), draft, ["Oil", "grease"]);
  assert.ok(choice);
  assert.deepEqual(apply(draft, { type: "putCsv", csv: choice, resource: "pr" }), draft);
});

test("a file can make its objects resources, which counts for its check", () => {
  const lift = put({ activity: "lift", attribute: "power", origin: undefined });
  const draft = apply(start(), classify("vessel", null), lift);
  const action = csv({ water: null }, { resources: ["vessel"] });
  assert.ok(action.type === "putCsv");

  const tried = draftWithCsv(draft, CATALOG, "pr", action.csv);
  assert.equal(tried.classes.objects.vessel, "pr");
  // Lifting now has two possible origins: that is asked later, and does not keep
  // the file from being checked.
  assert.deepEqual(tried.attributes, []);
  assert.ok(isCheckable(tried, CATALOG, "pr"));
  assert.equal(draft.classes.objects.vessel, undefined);
  assert.ok(!isCheckable(apply(draft, action), CATALOG, "pr"));
});

test("issues show the fields they are about, and which are of a file", () => {
  const issue = (kind: RowIssue["kind"], row: number | null, values: object = {}): RowIssue => ({
    kind,
    rows: 1,
    objectType: null,
    examples: [{ row, values }],
  });
  const missing = issue("missing_event", 1, { quantity: "1", flow: "oil" });
  assert.deepEqual(issueFields([missing]), ["event", "flow", "quantity"]);
  assert.deepEqual(issueFields([issue("invalid_interval", 1)]), ["start", "end"]);
  assert.deepEqual(csvIssues([missing, issue("invalid_quantity", null)]), [missing]);
});

test("reducing changes nothing in place, and gives the same result again", () => {
  const draft = start({ flows: [OIL] });
  const before = structuredClone(draft);
  assert.deepEqual(apply(draft, put(), csv({ a: null })), apply(draft, put(), csv({ a: null })));
  assert.deepEqual(draft, before);
});

test("a source is chosen step by step, each with what fits those before", () => {
  const draft = start();
  const progress = (form: typeof emptyForm) => progressOf(form, draft, CATALOG, "pr");
  let form = chooseActivity(emptyForm, "lift");
  assert.ok(!progress(form).hasAttribute);
  // An attribute of another activity does not count.
  assert.ok(!progress({ ...form, attribute: "diesel", direction: "consumed" }).hasAttribute);

  form = chooseAttribute(form, "power");
  assert.equal(form.newFlow.name, "power");
  assert.ok(progress(form).hasAttribute && !progress(form).hasDirection);
  form = { ...form, direction: "consumed" };
  assert.ok(progress(form).hasDirection && !progress(form).hasFlow);
  form = { ...form, newFlow: { ...form.newFlow, type: "energy", unit: "" } };
  assert.ok(!progress(form).hasFlow);
  form = { ...form, newFlow: { ...form.newFlow, unit: "kWh" } };
  // Forklift or vessel: a truck is a resource, but never lifts.
  assert.ok(progress(form).hasFlow && !progress(form).source);
  assert.ok(!progress({ ...form, origin: "truck" }).source);
  assert.equal(progress({ ...form, origin: "vessel" }).source?.origin, "vessel");
});

test("another activity starts over, and another attribute renames its own flow", () => {
  const form = chooseAttribute(chooseActivity(emptyForm, "drive"), "diesel");
  assert.equal(chooseAttribute(form, "co2").newFlow.name, "co2");
  const named = { ...form, newFlow: { ...form.newFlow, name: "fuel" } };
  assert.equal(chooseAttribute(named, "co2").newFlow.name, "fuel");

  const full = { ...form, id: "x", direction: "consumed" as const, origin: "truck" };
  assert.equal(chooseActivity(full, "drive"), full);
  assert.deepEqual(chooseActivity(full, "lift"), { ...emptyForm, id: "x", activity: "lift" });
});

test("a source that is edited is complete as it is", () => {
  const draft = apply(start(), put());
  const [source] = draft.attributes;
  const { source: choice } = progressOf(formOf(source), draft, CATALOG, "pr");
  assert.ok(choice);
  assert.deepEqual(apply(draft, { type: "putSource", source: choice }), draft);
});

test("a new flow needs a name of its own", () => {
  const draft = apply(start(), put());
  const form = {
    ...emptyForm,
    activity: "pack",
    attribute: "film",
    direction: "consumed" as const,
    newFlow: { ...FUEL, name: " fuel" },
  };
  assert.ok(!progressOf(form, draft, CATALOG, "pr").hasFlow);
});

test("an OCEL is ready with quantities that passed the check", () => {
  assert.ok(!ready(start()));
  assert.ok(!ready(apply(start(), classify("part", null))));
  const draft = apply(start(), put());
  assert.ok(ready(draft));
  for (const check of [
    { status: "idle" },
    { status: "pending" },
    { status: "failed", error: "" },
    {
      status: "done",
      result: {
        rows: 1,
        origins: [],
        csv: null,
        issues: [{ kind: "unknown_event", rows: 1, examples: [], objectType: null }],
      },
    },
  ] satisfies CheckState[]) {
    assert.ok(!ready(draft, false, check), check.status);
  }
});

test("an sOCEL is ready with any change, and keeps a flow", () => {
  const idle: CheckState = { status: "idle" };
  const draft = start({ flows: [OIL] });
  const edit = (change: object) => apply(draft, { type: "editFlow", id: "flow-0", change });
  assert.ok(!ready(draft, true, idle));
  assert.ok(ready(apply(draft, classify("part", null)), true, idle));
  assert.ok(ready(edit({ unit: "ml" }), true, idle));
  assert.ok(!ready(edit({ unit: "" }), true, idle));
  // A unit is changed without its quantities.
  assert.deepEqual(toEdits(edit({ unit: "ml" }), CATALOG, "pr").changed, [
    { name: "oil", flow: { name: "oil", type: "energy", unit: "ml" } },
  ]);
  assert.ok(!ready(apply(draft, { type: "removeFlow", id: "flow-0" }), true, idle));
});

test("a flow that is renamed keeps its unit exactly as it was saved", () => {
  const draft = apply(start({ flows: [{ ...OIL, unit: " BTU " }] }), {
    type: "editFlow",
    id: "flow-0",
    change: { name: "used oil" },
  });
  assert.equal(toEdits(draft, CATALOG, "pr").changed?.[0].flow.unit, " BTU ");
});

test("a check needs no types and units, and does not depend on them", () => {
  const draft = apply(start({ flows: [OIL] }), csv({ grease: null }), {
    type: "editFlow",
    id: "flow-0",
    change: { name: "used oil", unit: "" },
  });
  assert.ok(isCheckable(draft, CATALOG, "pr"));
  assert.ok(!ready(draft, true));
  const request = toCheck(draft, CATALOG, "pr");
  assert.deepEqual(request.added?.flows, []);
  assert.deepEqual(request.changed, [
    { name: "oil", flow: { name: "used oil", type: "energy", unit: "l" } },
  ]);
});

test("only changed classes are sent, and null for those taken away", () => {
  const draft = apply(start(), classify("part", null), classify("truck", "pr"));
  assert.deepEqual(toEdits(draft, CATALOG, "pr").classes, { events: {}, objects: { part: null } });
});
