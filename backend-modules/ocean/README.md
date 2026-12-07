# OCEAn backend module

Sustainability analysis of object-centric event logs for Ocelescope, mounted at
`/modules/ocean/v1`. For now it makes sOCELs out of OCELs and edits their flows.

## The sOCEL format

An sOCEL is an OCEL with flows and classes. The flows are close to the quantity
operations of a QEL: they are a function `q: E × O × F → ℝ`.

| Table | Columns |
| --- | --- |
| `flows` | `socel:flow` (name), `socel:flow_type`, `socel:unit` |
| `flow_quantities` | `ocel:eid`, `ocel:oid`, `socel:flow`, `socel:quantity` |
| `event_classes` (optional) | `ocel:activity`, `socel:class` |
| `object_classes` (optional) | `ocel:type`, `socel:class` |

- The event causes the flow; the object is its origin, where it happens.
- **Negative: the event takes (consumes) the flow. Positive: it produces it.**
- A combination has at most one row; without one its quantity is 0.
- Every quantity is finite and belongs to a defined flow. A flow has a unique
  name, a type and a unit.
- The type of a flow is a class of the flow taxonomy, of any level.
- An activity or object type has at most one class; without a row it has none.
- The origin can be a dummy object (see below).

### Taxonomies

`domain/taxonomy.py` defines the classes as trees of any depth (`Taxonomy` of
`TaxonomyNode`s). Logs store the path of a class: the keys from its root down to it,
separated by dots.

| Of | Classes |
| --- | --- |
| Events | `op` Operation |
| Objects | `hu` Handling Unit, `pr` Process Resource |
| Flows | Below |

```text
energy
├── electricity
├── fuel
└── gas
material
├── workpiece
├── auxiliary
│   └── fluid
│       ├── water
│       ├── coolant
│       ├── grease
│       └── oil
└── packaging
    ├── cardboard
    ├── plastic
    └── sticker
emission
```

Water, for example, is `material.auxiliary.fluid.water`.

Objects whose type is in the class `pr`, or in a subclass of it, are the process
resources, which can be origins. To add a class, add a node: the API, the checks and
the app follow the tree. Changing a key makes logs that use it invalid.

### Units

`domain/units.py` lists the units a flow can be given, in the order they are offered.
Logs store the symbol, in plain text: `m3`, which the app shows as m³. To add a unit,
add it to the list.

| Of | Symbols |
| --- | --- |
| Energy | `Wh` `kWh` `MWh` `GWh` `J` `kJ` `MJ` `GJ` |
| Mass | `mg` `g` `kg` `t` |
| Volume | `ml` `l` `m3` |
| Length and area | `m` `km` `m2` |
| Count | `pcs` |

A log with other units can be opened, and its flows keep them until they get another.
Changing a unit does not convert quantities: it changes only what they are
measured in.

### Checks of a log

`SOCEL.validate` (`adapters/extension.py`) checks this whenever a log is read as an
sOCEL. It does not check that events and objects exist: the host's filters remove
them but leave the rows of extensions. Edits drop such rows.

The host does not export empty tables, so the module never saves an sOCEL without
quantities. Logs of the earlier sOCEL format are not recognized or converted.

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
| POST `/csv-preview` | The columns of a CSV file, and its first rows |
| POST `/csv-flows` | The flows that a column of a CSV file names, with their number of rows; at most 100 |

An OCEL is never changed, only derived from; an sOCEL is only edited. Everything in
one request is saved, or nothing is. Invalid rows are counted by reason, with
up to three examples as they were written. Objects that are no process resources
are also counted by type. Edits work on an in-memory copy of the log, so they need memory for the
whole log.

## Generating flows

Quantities come from event attributes, a CSV file, or both. Resources are the objects
classified as process resources, including by the same request. Changing classes
later keeps the origins of the quantities that are there.

**Event attributes** are taken per activity. Their amounts are not negative;
`direction` gives the sign. The origin is an object of the source's `resourceType`
related to the event, else any related resource, else a dummy object. Of several, the
first by id is taken. A `resourceType` that no event of the activity is related to is
refused, as is an attribute that none of them has.

**CSV files** are UTF-8 text separated by commas or semicolons, with a decimal
point. `columns` gives the column of every field; without it, columns have the names
of their fields, in any case. Other columns are ignored. `flowNames` gives the names
that flows in the file get; others keep theirs. Every object they name has to be a
process resource; others are reported, and never replaced by a dummy object. The
fields decide between two forms:

- `event`, `flow`, `quantity` and optionally `object`:
  - A row's object is the origin; it and the event have to exist. If they are not
    related, `unlinked` says whether to relate them (`origin`) or to use a dummy
    object.
  - Without an object, the event's only related resource is the origin if
    `inferOrigin` is set (the default), else a dummy object.
- `object`, `flow`, `start`, `end`, `quantity`: every row gets a dummy event
  `e_iv_<object>_<flow>_<n>` of type `<ObjectType> <flow> interval` at its start,
  with the attributes `start_time` and `end_time`, related to the object
  (`measured object`). Later imports continue the numbers. An object and a
  flow have each interval once, in the file and the log: another with the same
  start and end is refused, whatever its quantity. Intervals that only overlap are
  not. Times without a zone are read in the time zone of the server, not UTC.

**Dummy objects** are named `<activity>.<flow>`, have the type `Dummy Object`, and
are shared by the activity's events with that flow, each related to it (`dummy
origin`). The activity is written without spaces: the host does not import OCEL's
`event_map_type`. If the name belongs to something else, the request is refused.
Renaming a flow keeps the ids generated for it; removing a flow also removes the
dummy objects and events no other flow uses.

## Checks

`pnpm run check:backend` in the repository root runs ruff, pyright, import-linter
and pytest. `tests/unit` tests rules with fakes; `tests/integration` uses real
DuckDB logs, host sessions and HTTP requests.
