"""The classes of a log's activities and object types."""

from collections.abc import Mapping
from dataclasses import dataclass, field

from ocelescope_module_ocean.domain.errors import UnknownClassError
from ocelescope_module_ocean.domain.taxonomy import (
    EVENT_TAXONOMY,
    OBJECT_TAXONOMY,
    PROCESS_RESOURCE,
    Taxonomy,
    is_within,
)


@dataclass(frozen=True)
class ClassChanges:
    """New classes by activity and by object type; None takes a class away. What
    is not named keeps its class."""

    events: Mapping[str, str | None] = field(default_factory=dict)
    objects: Mapping[str, str | None] = field(default_factory=dict)


@dataclass(frozen=True)
class Classes:
    """The path of the class by activity and by object type. What is not named
    has no class."""

    events: Mapping[str, str] = field(default_factory=dict)
    objects: Mapping[str, str] = field(default_factory=dict)

    def __post_init__(self) -> None:
        _check(self.events, EVENT_TAXONOMY)
        _check(self.objects, OBJECT_TAXONOMY)

    @property
    def resource_types(self) -> tuple[str, ...]:
        """The object types that are process resources, which can be origins."""
        return tuple(
            name for name, path in self.objects.items() if is_within(path, PROCESS_RESOURCE)
        )

    def changed(self, changes: ClassChanges) -> "Classes":
        return Classes(
            events=_merge(self.events, changes.events),
            objects=_merge(self.objects, changes.objects),
        )


def _check(classes: Mapping[str, str], taxonomy: Taxonomy) -> None:
    for path in classes.values():
        if path not in taxonomy:
            raise UnknownClassError(path)


def _merge(classes: Mapping[str, str], changes: Mapping[str, str | None]) -> dict[str, str]:
    merged = {**classes, **changes}
    return {name: path for name, path in merged.items() if path is not None}
