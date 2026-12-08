import assert from "node:assert/strict";
import { test } from "node:test";
import type { Cell, FlowTotals, Period } from "../src/api/ocean";
import { chosenFlow, dummyShare, groupFlows } from "../src/features/quantities/model/flows";
import { directionsOf, largest, shares, toMatrix } from "../src/features/quantities/model/matrix";
import { narrow, scopeParams, widen } from "../src/features/quantities/model/scope";
import {
  directionsOfMoves,
  levelOf,
  OTHERS,
  ordered,
  periodEnd,
  scaleOf,
  startOf,
  sumOf,
  toTimeline,
  traces,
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

test("a scope narrows and widens", () => {
  const scope = narrow({ objectType: "Truck" }, { activity: "Load" });
  assert.deepEqual(scope, { objectType: "Truck", activity: "Load" });
  assert.deepEqual(narrow(scope, { objectType: "Forklift" }), {
    objectType: "Forklift",
    activity: "Load",
  });
  assert.deepEqual(widen(scope, "objectType"), { activity: "Load" });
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
  assert.equal(startOf(starts, "2026-01-08"), starts[1]);
  assert.equal(startOf(starts, "2026-01-08 00:00"), starts[1]);
  assert.equal(startOf(starts, "2026-01-09"), undefined);
});

const DAYS = ["2026-01-01T00:00:00", "2026-01-02T00:00:00", "2026-01-03T00:00:00"];

test("a timeline has every period, with 0 where nothing moves", () => {
  const timeline = toTimeline({
    unit: "day",
    every: 1,
    starts: DAYS,
    periods: [period(DAYS[0], "m1", -2), period(DAYS[2], "m1", -1, 4), period(DAYS[2], null, -3)],
  });
  assert.deepEqual(timeline.total, { consumed: [-2, 0, -4], produced: [0, 0, 4] });
  assert.deepEqual(timeline.series.get("m1"), { consumed: [-2, 0, -1], produced: [0, 0, 4] });
  assert.deepEqual(timeline.series.get(OTHERS)?.consumed, [0, 0, -3]);
  assert.equal(sumOf(timeline.total), -2);
  assert.deepEqual(
    levelOf(timeline).map(({ time, level }) => [time.slice(8, 10), level]),
    [
      ["01", 0],
      ["02", -2],
      ["03", -2],
      ["04", -2],
    ],
  );
});

test("one way is drawn as how much, both ways apart, on one scale", () => {
  const oneWay = { consumed: [-2, 0], produced: [0, 0] };
  const bothWays = { consumed: [-1, 0], produced: [0, 3] };
  assert.deepEqual(traces(oneWay), [{ direction: "Amount", values: [2, 0] }]);
  assert.deepEqual(
    traces(bothWays).map(({ direction }) => direction),
    ["Consumed", "Produced"],
  );
  assert.deepEqual(directionsOfMoves(bothWays), ["consumed", "produced"]);
  assert.deepEqual(scaleOf([oneWay, bothWays]), [-1, 3]);
  assert.deepEqual(scaleOf([]), [0, 1]);
});

test("series keep the matrix's order, with the others last", () => {
  assert.deepEqual(ordered(["b", OTHERS, "c", "a"], ["c", "a"]), ["c", "a", "b", OTHERS]);
});
