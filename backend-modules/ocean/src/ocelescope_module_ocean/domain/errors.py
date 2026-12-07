"""Domain errors. The three categories are what callers react to; the classes
below them say what went wrong."""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from ocelescope_module_ocean.domain.flows import RowIssue


class OceanError(Exception):
    """Base of every error this module raises on purpose."""


class NotFoundError(OceanError):
    """Something the caller named does not exist."""


class ConflictError(OceanError):
    """The request contradicts the current state."""


class InvalidInputError(OceanError):
    """The input breaks a rule of the domain."""


class FlowNotFoundError(NotFoundError):
    def __init__(self, name: str) -> None:
        super().__init__(f"The log has no flow {name!r}.")


class LogNotFoundError(NotFoundError):
    def __init__(self, ocel_id: str) -> None:
        super().__init__(f"There is no log {ocel_id!r}.")


class FlowExistsError(ConflictError):
    def __init__(self, name: str) -> None:
        super().__init__(f"The log already has a flow {name!r}.")


class NotAnSocelError(ConflictError):
    def __init__(self) -> None:
        super().__init__("Only an sOCEL can be changed; create one from this log first.")


class AlreadyAnSocelError(ConflictError):
    def __init__(self) -> None:
        super().__init__("This log is an sOCEL already; change it instead.")


class DummyNameError(ConflictError):
    def __init__(self, name: str) -> None:
        super().__init__(
            f"The dummy object {name!r} cannot be created: its name belongs to another "
            "object, or to more than one activity."
        )


class EmptySocelError(ConflictError):
    def __init__(self) -> None:
        super().__init__("An sOCEL needs at least one flow quantity.")


class InvalidFlowError(InvalidInputError):
    pass


class InvalidLogError(InvalidInputError):
    pass


class InvalidCsvError(InvalidInputError):
    pass


class InvalidAttributeError(InvalidInputError):
    pass


class UnknownTypeError(InvalidInputError):
    def __init__(self, name: str) -> None:
        super().__init__(f"The log has no activity or object type {name!r} to classify.")


class UnknownClassError(InvalidInputError):
    def __init__(self, path: str) -> None:
        super().__init__(f"The taxonomy has no class {path!r} for this.")


class UnknownActivityError(InvalidInputError):
    def __init__(self, name: str) -> None:
        super().__init__(f"There are no events of type {name!r}.")


class NotLinkedError(InvalidInputError):
    def __init__(self, object_type: str, activity: str) -> None:
        super().__init__(f"No event of type {activity!r} is related to a {object_type!r}.")


class UnknownUnitError(InvalidInputError):
    def __init__(self, unit: str) -> None:
        super().__init__(f"{unit!r} is not one of the units flows are measured in.")


class NotAResourceError(InvalidInputError):
    def __init__(self, name: str) -> None:
        super().__init__(f"The object type {name!r} is not a process resource.")


class TooManyPeriodsError(InvalidInputError):
    def __init__(self, limit: int) -> None:
        super().__init__(f"The time is split into more than {limit} periods; take longer ones.")


class NoQuantitiesError(InvalidInputError):
    def __init__(self) -> None:
        super().__init__("There are no flow quantities to add.")


class UndefinedFlowsError(InvalidInputError):
    def __init__(self, names: Iterable[str]) -> None:
        super().__init__(f"These flows need a type and a unit: {', '.join(sorted(names))}.")


class UnusedFlowsError(InvalidInputError):
    def __init__(self, names: Iterable[str]) -> None:
        super().__init__(f"These flows have no quantities: {', '.join(sorted(names))}.")


class InvalidQuantitiesError(InvalidInputError):
    def __init__(self, issues: Sequence[RowIssue]) -> None:
        self.issues = tuple(issues)
        reasons = "; ".join(
            f"{issue.kind.replace('_', ' ')}: {issue.rows} rows "
            f"(e.g. {', '.join(example.label for example in issue.examples)})"
            for issue in issues
        )
        super().__init__(f"Some flow quantities are invalid: {reasons}.")
