"""What an sOCEL's quantities add up to, for one flow and parts of the log.

A quantity q(e, o, f) is signed: negative is consumed, positive produced. Sums of
different flows are not taken, as their units differ. Consumed sums are negative.
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from ocelescope_module_ocean.domain.flows import Flow

type TimeUnit = Literal["hour", "day", "week", "month", "year"]
type SeriesKey = Literal["activity", "object_type", "object"]


@dataclass(frozen=True)
class Scope:
    """The quantities looked at: of a flow, and optionally of an activity, an object
    type, an object, and events within [start, end). An interval's event belongs to
    every period it overlaps."""

    flow: str
    activity: str | None = None
    object_type: str | None = None
    object: str | None = None
    start: datetime | None = None
    end: datetime | None = None


@dataclass(frozen=True)
class FlowTotals:
    """A flow's quantities in the log as it is filtered. `at_dummies` is how much of
    the consumed and produced amount, without its sign, has a dummy object as origin."""

    flow: Flow
    quantities: int
    consumed: float
    produced: float
    at_dummies: float


@dataclass(frozen=True)
class Cell:
    """The quantities of the events of an activity at objects of a type."""

    activity: str
    object_type: str
    is_interval: bool
    is_dummy: bool
    quantities: int
    consumed: float
    produced: float


@dataclass(frozen=True)
class Period:
    """What a series consumed and produced in the period from `start`. A series of
    None holds all those that are not among the largest."""

    start: datetime
    series: str | None
    consumed: float
    produced: float


@dataclass(frozen=True)
class TimeSeries:
    """The periods from the first to the last quantity, by their starts, also those
    without any; and what the series consumed and produced in them."""

    unit: TimeUnit
    every: int
    starts: tuple[datetime, ...]
    periods: tuple[Period, ...]


@dataclass(frozen=True)
class QuantityRow:
    event: str
    activity: str
    time: datetime
    object: str
    object_type: str
    is_dummy: bool
    quantity: float


@dataclass(frozen=True)
class RowPage:
    rows: tuple[QuantityRow, ...]
    total: int
