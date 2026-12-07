import assert from "node:assert/strict";
import { test } from "node:test";
import { flattenTaxonomy } from "../src/lib/taxonomy";

test("a class has the labels of all levels down to it, after its parent", () => {
  const water = { path: "m.af.water", label: "Water", children: [] };
  const fluid = { path: "m.af", label: "Auxiliary fluid", children: [water] };
  const taxonomy = [
    { path: "m", label: "Material", children: [fluid] },
    { path: "e", label: "Energy", children: [] },
  ];
  assert.deepEqual(
    flattenTaxonomy(taxonomy).map(({ path, fullLabel, depth }) => [path, fullLabel, depth]),
    [
      ["m", "Material", 0],
      ["m.af", "Material.Auxiliary fluid", 1],
      ["m.af.water", "Material.Auxiliary fluid.Water", 2],
      ["e", "Energy", 0],
    ],
  );
});
