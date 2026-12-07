# Adding quantities

How OCEAn adds flow quantities to a log from event attributes and CSV files: the
steps it takes, the choices it offers, and when it creates objects, events and
relations that were not in the log.

The format itself is described in [The sOCEL format](socel-format.md). In short, a
quantity belongs to an **event**, an **origin** (an object), and a **flow**. A
negative quantity is consumed by the event, and a positive one is produced.

## Contents

1. [Overview](#overview)
2. [Process resources](#process-resources)
3. [From event attributes](#from-event-attributes)
4. [From CSV files](#from-csv-files)
5. [What OCEAn creates](#what-ocean-creates)
6. [Checks](#checks)
7. [Saving](#saving)
8. [Open questions](#open-questions)

## Overview

```mermaid
flowchart LR
    A[Classes] --> B[Sources]
    B --> C[Flows]
    C --> D[Check]
    D -->|no problems| E[Review]
    E --> F[Save]
    D -->|problems| B
```

1. **Classes:** choose which object types are process resources. Only process
   resources can be origins.
2. **Sources:** add event attributes, a CSV file or both.
3. **Flows:** give new flows a type and a unit from the
   [unit list](socel-format.md#units).
4. **Check:** the backend tries out the whole draft on a copy of the log, without
   saving it. This runs again whenever something relevant changes.
5. **Review:** shows changed classes, renamed flows and changed units, and the
   number and origins of the new quantities.
6. **Save:** a plain OCEL always becomes a **new** sOCEL. An existing sOCEL is
   updated **in place**. Either everything is saved or nothing is.

Both sources go through the same steps in the backend. First the quantities are
**staged**: the backend works out each new quantity and its origin. Then the whole
stage is checked, and it is added only if nothing is wrong.

## Process resources

An object type is a process resource if its class is **Process Resource** (`pr`) or
one of its subclasses. Changes to classes in the same save already count when
origins are chosen.

- Only process resources can be origins. **Handling units are never used**, even if
  they are the only object linked to an event.
- Every object a CSV names has to be a process resource. Otherwise the row is
  reported, never replaced by a dummy.
- If a later save changes an object type's class, the origins of quantities that
  are already saved stay the same.

## From event attributes

You choose one attribute of one **activity**, a **direction** and a **flow**.

| Step | What OCEAn does |
| --- | --- |
| Activity | Offers only activities with a usable attribute |
| Attribute | Offers only numeric attributes whose values are never negative, and not attributes that this draft already uses for the same activity |
| Direction | **Consumed** makes the quantities negative, and **Produced** keeps them positive |
| Flow | A new flow, or an existing one that the activity has no quantities of yet |
| Origin | Asked only if the activity's events are linked to more than one process resource type |

**Events without a value** for the attribute get no quantity. A value that isn't a
number is reported as an **invalid quantity**.

The backend also refuses an attribute that no event of the activity has, one with a
negative value, and a chosen origin type that isn't a process resource or that no
event of the activity is linked to.

### How the origin is chosen

For each event:

```mermaid
flowchart TD
    A[Event of the activity] --> B{Linked to an object of the chosen type?}
    B -->|yes| O[That object]
    B -->|no| C{Linked to any process resource?}
    C -->|yes| O2[That object]
    C -->|no| D["Dummy object activity.flow"]
```

- **Several matching objects:** the one with the lowest id is used, and it gets the
  **whole amount**. The amount isn't split.
- **Chosen type:** only asked if there is more than one possible type. If the
  activity is linked to just one, OCEAn uses it automatically. If there is none,
  the dummy is used.
- **Class changes later:** if a class change makes another type possible, Config
  asks for the origin again before you can save.
- **Relations:** the chosen object is already linked to the event, so no relation
  is added. A dummy is linked with the qualifier `dummy origin`.

## From CSV files

The dialog asks for one thing at a time:

| Step | What OCEAn does |
| --- | --- |
| File | Reads it as UTF-8 and shows its first three rows |
| Format | **Event** or **Interval**. If the column names fit only one, it is chosen automatically |
| Columns | Matches columns by name, such as `Event ID`, `ocel:oid` or `Amount`. A column can only be used for one field |
| Flows | Matches each flow name in the file with an existing flow, ignoring capitals, spaces and punctuation, or makes it a new flow. New flows need a type and a unit |
| Origins | Shows how many quantities go to each object type, and asks the two origin options if the file needs them |

**File rules:**
- **Text:** commas or semicolons separate columns, chosen by the first line. Numbers
  use a decimal point: `1,5` is reported as an invalid quantity.
- **Values:** values are trimmed, and an empty value counts as missing. Columns that
  aren't chosen are ignored.
- **Quantities:** the file gives the sign, so a negative value is consumed. There is
  no direction to choose, unlike for attributes.
- **Flow names:** a flow keeps the name it has in the log. The file only
  needs to name it the same way each time, and a flow can be renamed later.
- **Limits:** one CSV per save. A flow column with more than 100 different values is
  refused, because it is probably the wrong column.

### Event format: `event`, `flow`, `quantity` and optionally `object`

Each row adds a quantity to an existing event. Each row gets its own origin:

```mermaid
flowchart TD
    A[Row] --> B{Object given?}
    B -->|yes| C{Exists and is a process resource?}
    C -->|no| X[Reported: unknown object / not a process resource]
    C -->|yes| D{Linked to the event?}
    D -->|yes| O[The object]
    D -->|no| E{Unlinked objects}
    E -->|Link| L["The object, plus a new relation 'origin'"]
    E -->|Use dummy| DU["Dummy object activity.flow"]
    B -->|no| F{Infer missing origins}
    F -->|on| G{Event linked to exactly one process resource?}
    G -->|yes| R[That object]
    G -->|no| DU
    F -->|off| DU
```

#### Option: Unlinked objects

For rows whose object exists and is a process resource, but isn't linked to the
event. The option only appears if the file has such rows.

| Choice | Origin | What is added |
| --- | --- | --- |
| **Link** (default) | The row's object | An E2O relation between the event and the object, with the qualifier `origin` |
| **Use dummy** | The activity's dummy for the flow | The dummy if it doesn't exist yet, and a relation with the qualifier `dummy origin` |

**Use dummy** ignores the object that the row names.

#### Option: Infer missing origins

For rows without an object. The option only appears if the file has such rows.

| Choice | Origin |
| --- | --- |
| **On** (default) | The event's process resource if it's linked to **exactly one**. With none or several, the dummy |
| **Off** | Always the dummy |

Inference only uses relations that are already in the log, so it adds no relation
apart from the dummy's.

> **Unlike attributes:** with several linked process resources, an attribute uses
> the one with the lowest id, but a CSV row without an object uses the dummy.

### Interval format: `object`, `flow`, `start`, `end`, `quantity`

Use this for measurements over a period, such as a forklift's electricity per week.
There are no options: **the row's object is always the origin.** It must exist and
be a process resource.

Each row creates **one event**, which the quantity belongs to (see
[Interval events](#interval-events)).

- **Times:** such as `2023-05-22T00:00:00Z`, `2023-05-22 00:00:00` or `2023-05-22`.
  The start can't be after the end.
- **Time zones:** give one, such as `Z` or `+02:00`. **A time without one is currently
  read in the time zone of the server running the backend, not UTC.** On a server set
  to German time, `2023-05-22 00:00:00` becomes 22:00 UTC on the day before.
- **Repeats:** an object and a flow can have each interval only once, in the file
  and in the log. Another with the same start and end is refused, whatever its
  quantity and however its time zone is written. This also stops a file from being
  imported twice. Intervals that only overlap are allowed.

## What OCEAn creates

OCEAn adds nothing to the log apart from the quantities, except in these cases.

### Dummy objects

Created when a quantity has no known origin:

| Source | When |
| --- | --- |
| Attribute | The event is linked to no process resource |
| CSV, event format | **Use dummy** for an unlinked object, or a row without an object when the event isn't linked to exactly one process resource, or **Infer missing origins** is off |

- **Id:** `<activity>.<flow>`, with spaces removed from the activity. For example,
  `packallparts.power` for the activity `pack all parts`. The host doesn't import
  OCEL's own names without spaces (`event_map_type`).
- **Type:** `Dummy Object`. It has no class.
- **Shared:** all events of an activity with that flow share one dummy. Each event
  is linked to it with the qualifier `dummy origin`.
- **Reused:** if the dummy already exists from an earlier save, it is used again.
- **Name clash:** if the id already belongs to a real object, or a dummy of another
  activity, the save is refused with 409.

### Interval events

Created for every row of an interval file:

| Property | Value |
| --- | --- |
| Id | `e_iv_<object>_<flow>_<n>`, such as `e_iv_fl1_electricity_1`. Numbers continue after those already in the log |
| Activity | `<object type> <flow> interval`, such as `Forklift electricity interval` |
| Time | The start |
| Attributes | `start_time` and `end_time`. They are added to the log's events if they are missing, and can't hold other values |
| Relation | To the row's object, with the qualifier `measured object` |

### Relations

| Qualifier | Between | When |
| --- | --- | --- |
| `origin` | An event and the object of a CSV row | **Link** for a row whose object isn't linked to its event |
| `dummy origin` | An event and its dummy | Whenever a dummy is used |
| `measured object` | An interval event and its object | For every interval row |

A relation is only added if the event and object aren't linked yet.

### Removing a flow

Removing a flow removes its quantities, then the dummy objects and interval events
that no other quantity uses, with their relations. It also removes the classes of
activities and object types that are gone with them.

### Renaming a flow

Ids that were generated keep the old flow name, for example
`packallparts.power` after renaming `power` to `electricity`. New quantities of
the renamed flow use the new name.

## Checks

The check finds every problem with the new rows before anything is saved. Each row
is counted under the first problem found, in this order:

| Problem | Meaning |
| --- | --- |
| No event | A row of the event format has no event |
| Unknown event | The event isn't in the log |
| No flow | The row has no flow |
| No object | An interval row has no object |
| Unknown object | The object isn't in the log |
| Not a process resource | The object's type isn't a process resource. Config offers to make the type one |
| Invalid quantity | Not a finite number, for example `1,5`, `inf` or text |
| Invalid interval | A time that can't be read, or a start after the end |
| Repeated interval | The object and flow already have this interval |
| Duplicate quantity | The event, origin and flow already have a quantity, from this save or an earlier one. Quantities are never added up |

Config shows up to three example rows per problem, as written in the file, with the
faulty cells in red. Rows from the file come before those from attributes.

**Duplicates can also come from dummies.** For example, with **Use dummy**, two rows
for the same event and flow but different unlinked objects get the same dummy.

Before saving, the backend also refuses a save with no new quantities, flows that
are used but not defined, and new flows that have no quantities.

## Saving

| Log | What happens |
| --- | --- |
| Plain OCEL | A copy of the log **as currently filtered** becomes a new sOCEL. The OCEL itself is unchanged |
| sOCEL | The **whole log, without filters,** is changed, written to a new file, and then replaces the old one. Requests that are still reading the old file can finish |

Changes are made in this order: classes, removed flows, changed flows, then new
quantities. That way new quantities can use a flow's new name and the new classes.

Changing a flow's unit only changes its label: the quantities aren't converted.

## Open questions

These were decided for now and may still change:

- **Several resources:** attributes use the one with the lowest id and give it the
  whole amount. Should the amount be split, or the E2O qualifier decide?
- **E2O qualifiers:** origins don't depend on how an event and object are related.
  Should a qualifier such as `operated by` be preferred?
- **Dummy names:** `<activity>.<flow>` without spaces, because of the host. Should
  dummies use another scheme?
- **The `origin` qualifier:** is it the right name for relations added by **Link**?
- **Renamed flows:** generated ids keep the old flow name.
- **Overlapping intervals:** only identical intervals are refused.
- **Times without a time zone:** read in the server's time zone. They should
  probably be read as UTC, so the result doesn't depend on the server.
