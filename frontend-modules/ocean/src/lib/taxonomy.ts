import type { TaxonomyNode } from "../api/ocean";

/** A class in a list, as deep as it lies in its tree. */
export interface TaxonomyEntry {
  path: string;
  label: string;
  /** The labels from its root down to it, such as "Material.Workpiece". */
  fullLabel: string;
  depth: number;
}

/** The classes of a tree, each before its subclasses. */
export function flattenTaxonomy(
  nodes: readonly TaxonomyNode[],
  parents: readonly string[] = [],
): TaxonomyEntry[] {
  return nodes.flatMap(({ path, label, children }) => {
    const labels = [...parents, label];
    return [
      { path, label, fullLabel: labels.join("."), depth: parents.length },
      ...flattenTaxonomy(children, labels),
    ];
  });
}

/** Whether a class is `ancestor` or one of its subclasses, whatever their depth. */
export function isWithin(path: string, ancestor: string): boolean {
  return path === ancestor || path.startsWith(`${ancestor}.`);
}

/** The label of a class of a tree. */
export const classLabel = (nodes: readonly TaxonomyNode[], path: string): string =>
  flattenTaxonomy(nodes).find((entry) => entry.path === path)?.label ?? path;
