import pytest

from ocelescope_module_ocean.domain.classes import ClassChanges, Classes
from ocelescope_module_ocean.domain.errors import UnknownClassError
from ocelescope_module_ocean.domain.taxonomy import FLOW_TAXONOMY, Taxonomy, TaxonomyNode, is_within

NESTED = Taxonomy(
    (
        TaxonomyNode(
            "a",
            "A",
            (TaxonomyNode("x", "X", (TaxonomyNode("deep", "Deep"),)), TaxonomyNode("y", "Y")),
        ),
        # The same key as a node elsewhere in the tree.
        TaxonomyNode("x", "Another X"),
    )
)


def test_paths_lead_from_the_root_to_every_class_in_order() -> None:
    assert list(NESTED.paths()) == ["a", "a.x", "a.x.deep", "a.y", "x"]


def test_only_whole_paths_are_classes() -> None:
    assert "a.x.deep" in NESTED
    for path in ("deep", "x.deep", "a.", "", "A", None):
        assert path not in NESTED


@pytest.mark.parametrize(
    ("path", "ancestor", "expected"),
    [
        ("pr", "pr", True),
        ("pr.storage", "pr", True),
        ("pr.storage.cold", "pr", True),
        ("pr", "pr.storage", False),
        ("print", "pr", False),
        ("hu.pr", "pr", False),
    ],
)
def test_a_class_is_within_itself_and_its_ancestors(
    path: str, ancestor: str, expected: bool
) -> None:
    assert is_within(path, ancestor) is expected


def test_keys_are_unique_among_siblings_and_hold_no_separator() -> None:
    twins = (TaxonomyNode("a", "A"), TaxonomyNode("a", "B"))
    with pytest.raises(ValueError):
        Taxonomy(twins)
    with pytest.raises(ValueError):
        TaxonomyNode("root", "Root", twins)
    for key in ("", "a.b"):
        with pytest.raises(ValueError):
            TaxonomyNode(key, "Label")


def test_the_flow_taxonomy_has_exactly_the_agreed_paths() -> None:
    assert list(FLOW_TAXONOMY.paths()) == [
        "energy",
        "energy.electricity",
        "energy.fuel",
        "energy.gas",
        "material",
        "material.workpiece",
        "material.auxiliary",
        "material.auxiliary.fluid",
        "material.auxiliary.fluid.water",
        "material.auxiliary.fluid.coolant",
        "material.auxiliary.fluid.grease",
        "material.auxiliary.fluid.oil",
        "material.packaging",
        "material.packaging.cardboard",
        "material.packaging.plastic",
        "material.packaging.sticker",
        "emission",
    ]


def test_only_process_resources_are_resources() -> None:
    classes = Classes(objects={"machine": "pr", "part": "hu", "worker": "pr"})
    assert classes.resource_types == ("machine", "worker")


def test_changes_set_replace_and_take_away_classes() -> None:
    before = Classes(events={"mill": "op", "pack": "op"}, objects={"part": "hu"})
    after = before.changed(
        ClassChanges(events={"mill": None, "ship": "op", "wait": None}, objects={"part": "pr"})
    )
    assert after == Classes(events={"pack": "op", "ship": "op"}, objects={"part": "pr"})


@pytest.mark.parametrize(
    "changes",
    [
        ClassChanges(events={"mill": "hu"}),
        ClassChanges(objects={"part": "op"}),
        ClassChanges(objects={"part": "pr.unknown"}),
        ClassChanges(objects={"part": ""}),
    ],
)
def test_a_class_is_of_the_right_taxonomy(changes: ClassChanges) -> None:
    with pytest.raises(UnknownClassError):
        Classes().changed(changes)
