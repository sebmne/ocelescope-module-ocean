"""Reading CSV files of flow quantities into DuckDB."""

import csv
import io
from collections import Counter
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from itertools import islice
from tempfile import NamedTemporaryFile

import duckdb
from ocelescope.util.sql import ident, literal

from ocelescope_module_ocean.domain.errors import InvalidCsvError
from ocelescope_module_ocean.domain.flows import (
    CsvField,
    CsvFlow,
    CsvForm,
    CsvPreview,
    CsvSource,
)

CSV_TABLE = "csv_rows"

_FIELDS: tuple[CsvField, ...] = ("event", "object", "flow", "quantity", "start", "end")
_REQUIRED: dict[CsvForm, set[CsvField]] = {
    "event": {"event", "flow", "quantity"},
    "interval": {"object", "flow", "start", "end", "quantity"},
}
_PREVIEW_ROWS = 3
# A column with more values than this does not hold the names of flows.
_MAX_FLOWS = 100


def load_csv(con: duckdb.DuckDBPyConnection, source: CsvSource) -> CsvForm:
    """Load the file's rows into the temporary table `csv_rows`, numbered from 1.

    It has every field as trimmed text; what the file leaves out or empty is NULL.
    Flows have the names that the source gives them.
    """
    header, delimiter = _header(source.content)
    columns = _columns(header, source.columns)
    form = _form(columns)
    selected = ", ".join(
        f"{_text(header, columns[field])} AS {ident(field)}"
        if field in columns
        else f"NULL::VARCHAR AS {ident(field)}"
        for field in _FIELDS
    )
    with _scan(source.content, header, delimiter) as rows:
        _execute(
            con,
            f"""CREATE OR REPLACE TEMP TABLE {CSV_TABLE} AS
            SELECT row_number() OVER () AS number, {selected} FROM {rows}""",
        )
    con.execute("CREATE OR REPLACE TEMP TABLE csv_names (old VARCHAR, name VARCHAR)")
    for names in source.flow_names.items():
        con.execute("INSERT INTO csv_names VALUES (?, ?)", names)
    con.execute(f"UPDATE {CSV_TABLE} SET flow = n.name FROM csv_names n WHERE flow = n.old")
    return form


def csv_preview(content: str) -> CsvPreview:
    """The named columns of a CSV file, and its first rows."""
    header, delimiter = _header(content)
    if not any(header):
        raise InvalidCsvError("The CSV file has no columns.")
    named = [index for index, name in enumerate(header) if name]
    rows = islice(filter(None, _parse(content, delimiter)), 1, _PREVIEW_ROWS + 1)
    return CsvPreview(
        columns=tuple(header[index] for index in named),
        rows=tuple(
            tuple(row[index].strip() if index < len(row) else "" for index in named) for row in rows
        ),
    )


def csv_flows(content: str, column: str) -> tuple[CsvFlow, ...]:
    """The flows that a column of a CSV file names."""
    header, delimiter = _header(content)
    if not column or column not in header:
        raise InvalidCsvError(f"The CSV file has no column {column!r}.")
    with (
        duckdb.connect(":memory:") as con,
        _scan(content, header, delimiter) as rows,
    ):
        found = _execute(
            con,
            f"""SELECT {_text(header, column)} AS name, count(*) FROM {rows}
            WHERE name IS NOT NULL GROUP BY ALL ORDER BY name LIMIT {_MAX_FLOWS + 1}""",
        ).fetchall()
    if len(found) > _MAX_FLOWS:
        raise InvalidCsvError(
            f"The column {column!r} has more than {_MAX_FLOWS} different values, "
            "too many to be flows."
        )
    return tuple(CsvFlow(*row) for row in found)


def _parse(content: str, delimiter: str) -> Iterator[list[str]]:
    text = io.StringIO(content.removeprefix("﻿"), newline="")
    try:
        yield from csv.reader(text, delimiter=delimiter)
    except csv.Error as error:
        raise InvalidCsvError(f"The CSV file cannot be read: {error}") from error


def _header(content: str) -> tuple[list[str], str]:
    """The names of the columns, and the delimiter: a comma or a semicolon. Columns
    can have no name, but two cannot have the same."""
    delimiter = ";" if ";" in content.partition("\n")[0] else ","
    header = [name.strip() for name in next(_parse(content, delimiter), [])]
    _check_unique(filter(None, header))
    return header, delimiter


def _check_unique(columns: Iterator[str]) -> None:
    repeated = [name for name, uses in Counter(columns).items() if uses > 1]
    if repeated:
        raise InvalidCsvError(f"The CSV file has the column {repeated[0]!r} more than once.")


def _columns(header: list[str], chosen: Mapping[CsvField, str] | None) -> Mapping[CsvField, str]:
    """The column of every field: the chosen one, or the one with the field's name."""
    if chosen is None:
        fields = [name for name in header if name.lower() in _FIELDS]
        _check_unique(name.lower() for name in fields)
        by_name = {name.lower(): name for name in fields}
        return {field: by_name[field] for field in _FIELDS if field in by_name}
    for column, uses in Counter(chosen.values()).items():
        if not column or column not in header:
            raise InvalidCsvError(f"The CSV file has no column {column!r}.")
        if uses > 1:
            raise InvalidCsvError(f"The column {column!r} is chosen more than once.")
    return chosen


def _form(columns: Mapping[CsvField, str]) -> CsvForm:
    present = set(columns)
    if "event" in present and present & {"start", "end"}:
        raise InvalidCsvError("The CSV file can have either event, or start and end.")
    for form, required in _REQUIRED.items():
        if required <= present:
            return form
    raise InvalidCsvError(
        "The CSV file needs the columns event, flow, quantity and optionally object; "
        "or object, flow, start, end and quantity."
    )


@contextmanager
def _scan(content: str, header: list[str], delimiter: str) -> Iterator[str]:
    """SQL that reads the rows as text. Columns are named by their position, as
    their own names can be missing or differ only in case."""
    types = ", ".join(f"c{index}: 'VARCHAR'" for index in range(len(header)))
    with NamedTemporaryFile("w", suffix=".csv", encoding="utf-8", newline="") as file:
        file.write(content.removeprefix("﻿"))
        file.flush()
        yield (
            f"read_csv({literal(file.name)}, auto_detect = false, header = true, "
            f"quote = '\"', escape = '\"', delim = '{delimiter}', columns = {{{types}}})"
        )


def _text(header: list[str], column: str) -> str:
    """SQL for the trimmed text of a column, or NULL if there is none."""
    return f"nullif(trim(c{header.index(column)}), '')"


def _execute(con: duckdb.DuckDBPyConnection, query: str) -> duckdb.DuckDBPyConnection:
    try:
        return con.execute(query)
    except duckdb.Error as error:
        reason = str(error).partition("\n")[0]
        raise InvalidCsvError(f"The CSV file cannot be read: {reason}") from error
