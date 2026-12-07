"""Taxonomies: trees of classes. The path of a class is the keys from its root
down to it, e.g. "pr" or "pr.storage"; it is what logs store."""

from collections.abc import Iterator
from dataclasses import dataclass

SEPARATOR = "."


@dataclass(frozen=True)
class TaxonomyNode:
    """A class and its subclasses."""

    key: str
    label: str
    children: tuple["TaxonomyNode", ...] = ()

    def __post_init__(self) -> None:
        if not self.key or SEPARATOR in self.key:
            raise ValueError(f"{self.key!r} cannot be the key of a class.")
        _check_unique(self.children)


@dataclass(frozen=True)
class Taxonomy:
    """A tree of classes, with any number of roots."""

    roots: tuple[TaxonomyNode, ...]

    def __post_init__(self) -> None:
        _check_unique(self.roots)

    def __contains__(self, path: object) -> bool:
        return path in set(self.paths())

    def paths(self) -> Iterator[str]:
        """The paths of all classes, each before those of its subclasses."""
        yield from _paths(self.roots, "")


def is_within(path: str, ancestor: str) -> bool:
    """Whether a class is `ancestor` or one of its direct or indirect subclasses."""
    return path == ancestor or path.startswith(ancestor + SEPARATOR)


def _paths(nodes: tuple[TaxonomyNode, ...], prefix: str) -> Iterator[str]:
    for node in nodes:
        path = prefix + node.key
        yield path
        yield from _paths(node.children, path + SEPARATOR)


def _check_unique(siblings: tuple[TaxonomyNode, ...]) -> None:
    if len({node.key for node in siblings}) != len(siblings):
        raise ValueError("Sibling classes need different keys.")


EVENT_TAXONOMY = Taxonomy((TaxonomyNode("op", "Operation"),))

PROCESS_RESOURCE = "pr"
OBJECT_TAXONOMY = Taxonomy(
    (
        TaxonomyNode("hu", "Handling Unit"),
        TaxonomyNode(PROCESS_RESOURCE, "Process Resource"),
    )
)

FLOW_TAXONOMY = Taxonomy(
    (
        TaxonomyNode(
            "energy",
            "Energy",
            (
                TaxonomyNode("electricity", "Electricity"),
                TaxonomyNode("fuel", "Fuel"),
                TaxonomyNode("gas", "Gas"),
            ),
        ),
        TaxonomyNode(
            "material",
            "Material",
            (
                TaxonomyNode("workpiece", "Workpiece"),
                TaxonomyNode(
                    "auxiliary",
                    "Auxiliary",
                    (
                        TaxonomyNode(
                            "fluid",
                            "Fluid",
                            (
                                TaxonomyNode("water", "Water"),
                                TaxonomyNode("coolant", "Coolant"),
                                TaxonomyNode("grease", "Grease"),
                                TaxonomyNode("oil", "Oil"),
                            ),
                        ),
                    ),
                ),
                TaxonomyNode(
                    "packaging",
                    "Packaging",
                    (
                        TaxonomyNode("cardboard", "Cardboard"),
                        TaxonomyNode("plastic", "Plastic"),
                        TaxonomyNode("sticker", "Sticker"),
                    ),
                ),
            ),
        ),
        TaxonomyNode("emission", "Emission"),
    )
)
