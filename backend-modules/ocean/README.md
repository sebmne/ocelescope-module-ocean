# OCEAn backend module

Sustainability analysis of object-centric event logs for Ocelescope, mounted at
`/modules/ocean/v1`. For now it makes sOCELs out of OCELs and edits their flows.

The sOCEL format, the taxonomies and the units are described in
[`docs/socel-format.md`](../../docs/socel-format.md). How quantities are added from
event attributes and CSV files is described in
[`docs/adding-quantities.md`](../../docs/adding-quantities.md).

## Structure

```text
src/ocelescope_module_ocean/
├── domain/       Values and errors: plain Python
├── services/     Rules for editing logs, and the Protocol of what they need
├── adapters/     The sOCEL extension, DuckDB and the host's session
├── api/          Thin routes, HTTP schemas and error statuses
└── module.py     Registration with the host
```

Imports point from the top layer to the bottom one: module, api, adapters,
services, domain. Import-linter enforces this, and keeps the web framework, the
host and the database out of services and domain.

Domain errors belong to one of three categories, which `api/errors.py` answers with
404, 409 or 422. A new error only needs a category.

## HTTP API

| Method and path | Result |
| --- | --- |
| GET `/taxonomies` | The classes of activities and object types, and the types of flows |
| GET `/units` | The units a flow can be given |
| GET `/logs/{ocel_id}/socel` | An sOCEL's classes, and its flows with their number of quantities and activities |
| POST `/logs/{ocel_id}/derivations` | New sOCEL from an OCEL as currently filtered |
| PATCH `/logs/{ocel_id}/socel` | Edit the original sOCEL: classes, then removals, changes and additions of flows |
| POST `/logs/{ocel_id}/check` | What edits would add to an OCEL or sOCEL: rows with issues, the origins of quantities, and what a CSV file holds. Nothing is saved |
| GET `/logs/{ocel_id}/quantities/flows` | Every flow with how many quantities it has, the sums of those consumed (negative) and produced, and how much is at dummy objects |
| GET `/logs/{ocel_id}/quantities/cells` | A flow's quantities by activity and object type |
| GET `/logs/{ocel_id}/quantities/time` | A flow's quantities per period, by activity, object type or object; at most 1,000 periods and 10 series, the rest summed |
| GET `/logs/{ocel_id}/quantities/rows` | A flow's quantities by time, a page at a time |
| POST `/csv-preview` | The columns of a CSV file, and its first rows |
| POST `/csv-flows` | The flows that a column of a CSV file names, with their number of rows; at most 100 |

An OCEL is never changed, only derived from; an sOCEL is only edited. Everything in
one request is saved, or nothing is. Invalid rows are counted by reason, with
up to three examples as they were written. Objects that are no process resources
are also counted by type. Edits work on an in-memory copy of the log, so they need
memory for the whole log.

The `quantities` endpoints read the log as it is filtered, and count only
quantities whose event and object it still has. All but `flows` take a scope:
`flow`, and optionally `activity`, `objectType`, `object`, and `start` and `end` for
events in that time. An interval's event belongs to every period it overlaps, and
its quantity is spread over them. The page that uses them is described in
[`docs/quantities-page.md`](../../docs/quantities-page.md).

### Request fields

What the fields of `added` stand for, as described in
[`docs/adding-quantities.md`](../../docs/adding-quantities.md):

| Field | Meaning |
| --- | --- |
| `flows` | The definitions of the new flows |
| `attributes[].direction` | `consumed` makes the amounts negative, `produced` keeps them positive |
| `attributes[].resourceType` | The preferred origin type. It has to be a process resource that events of the activity are related to |
| `csv.columns` | The column of every field. Without it, columns with the names of the fields are used, in any case |
| `csv.flowNames` | The names that flows in the file get. Others keep their own |
| `csv.unlinked` | **Unlinked objects:** `link` (default) or `dummy` |
| `csv.inferOrigin` | **Infer missing origins**, on by default |

## Checks

`pnpm run check:backend` in the repository root runs ruff, pyright, import-linter
and pytest. `tests/unit` tests rules with fakes; `tests/integration` uses real
DuckDB logs, host sessions and HTTP requests.
