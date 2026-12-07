"""The units flows are measured in, in the order they are offered.

Logs store the symbol, in plain text, so that every unit has a single spelling. They
are units of the SI and those accepted for use with it, and pieces.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class Unit:
    """`symbol` is what logs store, and `label` how it is written for readers."""

    symbol: str
    label: str


def _plain(*symbols: str) -> tuple[Unit, ...]:
    return tuple(Unit(symbol, symbol) for symbol in symbols)


UNITS = (
    # Energy
    *_plain("Wh", "kWh", "MWh", "GWh", "J", "kJ", "MJ", "GJ"),
    # Mass
    *_plain("mg", "g", "kg", "t"),
    # Volume
    *_plain("ml", "l"),
    Unit("m3", "m³"),
    # Length and area
    *_plain("m", "km"),
    Unit("m2", "m²"),
    # Count
    *_plain("pcs"),
)

SYMBOLS = frozenset(unit.symbol for unit in UNITS)
