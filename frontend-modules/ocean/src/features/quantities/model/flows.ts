import type { FlowTotals, TaxonomyNode } from "../../../api/ocean";

export interface FlowGroup {
  /** The class at the root of the flow taxonomy, or null for a type it lacks. */
  label: string | null;
  flows: FlowTotals[];
}

/** The flows by the root of their type, in the order of the taxonomy, each group
 * by name. */
export function groupFlows(
  flows: readonly FlowTotals[],
  taxonomy: readonly TaxonomyNode[],
): FlowGroup[] {
  const rootOf = (type: string) =>
    taxonomy.find(({ path }) => type === path || type.startsWith(`${path}.`));
  const groups: FlowGroup[] = [
    ...taxonomy.map(({ label }) => ({ label, flows: [] as FlowTotals[] })),
    { label: null, flows: [] },
  ];
  for (const totals of flows) {
    const root = rootOf(totals.flow.type);
    const group = groups.find(({ label }) => label === (root?.label ?? null));
    group?.flows.push(totals);
  }
  return groups
    .filter(({ flows }) => flows.length > 0)
    .map((group) => ({
      ...group,
      flows: group.flows.toSorted((a, b) => a.flow.name.localeCompare(b.flow.name)),
    }));
}

/** How much of what moves is at dummy objects, from 0 to 1. */
export function dummyShare({ consumed, produced, atDummies }: FlowTotals) {
  const moved = -consumed + produced;
  return moved === 0 ? 0 : atDummies / moved;
}

/** The flow to show: the chosen one while it is there, else the first. */
export const chosenFlow = (flows: readonly FlowTotals[], chosen: string | undefined) =>
  flows.find(({ flow }) => flow.name === chosen)?.flow.name ?? flows[0]?.flow.name;
