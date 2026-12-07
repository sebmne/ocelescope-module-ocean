import assert from "node:assert/strict";
import { test } from "node:test";
import type { Cell, FlowTotals, Period } from "../src/api/ocean";
import { chosenFlow, dummyShare, groupFlows } from "../src/features/quantities/model/flows";
import { directionsOf, largest, shares, toMatrix } from "../src/features/quantities/model/matrix";
import { narrow, scopeParams, widen } from "../src/features/quantities/model/scope";
import {
  levelRows,
  OTHERS,
  periodEnd,
  periodRows,
  periodStarts,
} from "../src/features/quantities/model/time";
import { formatShare, formatSigned } from "../src/lib/format";

const totals = (name: string, type: string, consumed = -1, produced = 0): FlowTotals => ({
  flow: { name, type, unit: "kWh" },
  quantities: 1,
  consumed,
  produced,
  atDummies: 0,
});
const TAXONOMY = [
  { path: "energy", label: "Energy", children: [] },
  { path: "material", label: "Material", children: [] },
];

test("flows are grouped by the root of their type, in the taxonomy's order", () => {
  const groups = groupFlows(
    [
      totals("water", "material.fluid"),
      totals("power", "energy.electricity"),
      totals("gas", "energy"),
      totals("old", "energyx"),
    ],
    TAXONOMY,
  );
  assert.deepEqual(
    groups.map(({ label, flows }) => [label, flows.map(({ flow }) => flow.name)]),
    [
      ["Energy", ["gas", "power"]],
      ["Material", ["water"]],
      [null, ["old"]],
    ],
  );
});

test("shares are of what moves, whatever its sign", () => {
  assert.equal(dummyShare({ ...totals("a", "energy", -3, 1), atDummies: 1 }), 0.25);
  assert.equal(formatShare(0.004), "<1%");
  assert.equal(formatSigned(-15.5), "−15.5");
  assert.equal(formatSigned(1234.5), "+1,235");
  assert.equal(formatSigned(-0.0098666), "−0.00987");
});

test("the chosen flow is kept while it is there", () => {
  const flows = [totals("a", "energy"), totals("b", "energy")];
  assert.equal(chosenFlow(flows, "b"), "b");
  assert.equal(chosenFlow(flows, "gone"), "a");
  assert.equal(chosenFlow([], "a"), undefined);
});

test("a scope narrows and widens, and lets go of an object of another type", () => {
  const scope = narrow({ objectType: "Truck", object: "t1" }, { activity: "Load" });
  assert.deepEqual(scope, { objectType: "Truck", object: "t1", activity: "Load" });
  assert.deepEqual(narrow(scope, { objectType: "Forklift" }), {
    objectType: "Forklift",
    activity: "Load",
  });
  assert.deepEqual(widen(scope, "object"), { objectType: "Truck", activity: "Load" });
  const period = { start: "2026-01-01T00:00:00", end: "2026-01-02T00:00:00" };
  assert.deepEqual(scopeParams({ period }), period);
});

const cell = (activity: string, objectType: string, consumed: number, extra = {}): Cell => ({
  activity,
  objectType,
  consumed,
  produced: 0,
  quantities: 1,
  isInterval: false,
  isDummy: false,
  ...extra,
});

test("the matrix puts the largest first, and dummies and intervals last", () => {
  const matrix = toMatrix([
    cell("Press", "Machine", -1),
    cell("Coat", "Machine", -5),
    cell("Coat", "Dummy Object", -50, { isDummy: true }),
    cell("Machine power interval", "Machine", -100, { isInterval: true }),
  ]);
  assert.deepEqual(matrix.activities, ["Coat", "Press", "Machine power interval"]);
  assert.deepEqual(matrix.objectTypes, ["Machine", "Dummy Object"]);
  assert.equal(matrix.cells[1][0]?.consumed, -50);
  assert.equal(matrix.cells[1][1], undefined);
  assert.deepEqual(matrix.total, { consumed: -156, produced: 0, quantities: 4 });
  assert.equal(matrix.byActivity.get("Coat")?.consumed, -55);
});

test("bars are scaled by what moves through the largest", () => {
  const totals = [
    { consumed: -3, produced: 1, quantities: 2 },
    { consumed: 0, produced: 2, quantities: 1 },
  ];
  assert.equal(largest(totals), 4);
  assert.deepEqual(shares(totals[0], 4), { consumed: 0.75, produced: 0.25 });
  assert.equal(largest([]), Number.EPSILON);
  assert.deepEqual(directionsOf(totals[0]), ["consumed", "produced"]);
  assert.deepEqual(directionsOf(totals[1]), ["produced"]);
  assert.deepEqual(directionsOf({ consumed: 0, produced: 0, quantities: 0 }), []);
});

const period = (start: string, series: string | null, consumed: number, produced = 0): Period => ({
  start,
  series,
  consumed,
  produced,
});

test("a period ends where the next starts, and the last as long as the one before", () => {
  const starts = ["2026-01-01T00:00:00", "2026-01-08T00:00:00"];
  assert.equal(periodEnd(starts, starts[0]), starts[1]);
  assert.equal(periodEnd(starts, starts[1]), "2026-01-15T00:00:00");
  assert.equal(periodEnd(["2026-01-01T00:00:00"], "2026-01-01T00:00:00"), "2026-01-02T00:00:00");
});

test("levels run from 0 and every series has a value at every time", () => {
  const periods = [
    period("2026-01-01T00:00:00", "m1", -2),
    period("2026-01-02T00:00:00", "m1", -1, 4),
    period("2026-01-02T00:00:00", null, -3),
  ];
  assert.deepEqual(periodStarts(periods), ["2026-01-01T00:00:00", "2026-01-02T00:00:00"]);
  assert.deepEqual(
    periodRows(periods).map(({ series, value }) => [series, value]),
    [
      ["m1", -2],
      ["m1", 3],
      [OTHERS, -3],
    ],
  );
  assert.deepEqual(
    levelRows(periods).map(({ time, series, value }) => [time.slice(8, 10), series, value]),
    [
      ["01", "m1", 0],
      ["02", "m1", -2],
      ["03", "m1", 1],
      ["01", OTHERS, 0],
      ["02", OTHERS, 0],
      ["03", OTHERS, -3],
    ],
  );
});
