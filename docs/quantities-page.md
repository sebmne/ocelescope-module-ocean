# The Quantities page

How the Quantities page shows an sOCEL's quantities, and why it's built this way.

## What it shows

A quantity `q(e, o, f)` belongs to an event, an origin object and a flow (see
[The sOCEL format](socel-format.md)). Together, the quantities form a sparse
three-dimensional table, and every view on the page adds it up over some of its
dimensions. Three rules follow from this:

1. **One flow at a time.** Flows have different units, so the page never adds up
   different flows. Every number belongs to the chosen flow.
2. **Consumed and produced stay apart.** Adding them would hide both: 100 consumed
   and 100 produced give 0. Totals show both, and the net only as a summary.
   The direction is shown by its icon, ↓ consumed and ↑ produced as in Config, and
   by the sign. How much moves is shown in Ocelescope's blue, stronger for more.
   Orange and aqua only tell consumed and produced apart where something moves both
   ways, as most flows move one way, and colours by direction would only repeat
   the sign, read as a warning, or be taken for an activity's colour.
3. **Events and objects are grouped.** Events by their activity and time, and
   objects by their type. For one flow, activity × object type answers two questions
   at once: which step causes the flow, and where it happens.

The page follows Ocelescope's filters: only quantities whose event and object the
filtered log still has are counted.

## Layout

| Part | Shows |
| --- | --- |
| **Flow map** | Every flow, grouped by the root of its type (Energy, Material, Emission). Each tile shows which ways the flow moves, the number of quantities, the unit, and the share at dummy objects. Tiles don't compare amounts, as units differ |
| **Scope** | What the page is narrowed to: an activity, an origin type, an origin and a period. Each can be removed |
| **Balance** | Consumed, produced and net of the scope, and the number of quantities |
| **Activity × origin** | A grid of object types by activities. Each cell shows its direction and net, and is tinted by how much moves; one that moves both ways also shows how much each. Totals of each row and column are at its end, as bars on one scale |
| **Over time** | Per period, or as a level, by activity, origin type or origin |
| **Quantities** | The rows behind the totals, by time, 50 at a time |

**Choosing narrows everything.** A cell narrows to its activity and origin type, an
activity or origin type to itself, a bar in the time chart to its period, and an
object in the rows to that object. Cells and labels are buttons, so the keyboard
works too.

### Dummies and intervals

Generated objects and events are shown apart from the process:

- **Dummy objects** are a row of their own in the grid, with an amber badge, as in
  the rows. A flow's tile shows the share at dummies, which tells how
  much of the flow has an unknown origin.
- **Interval events** are a column of their own, marked with a calendar icon, as
  they are measurements, not steps of the process.

## Over time

| Mode | Shows |
| --- | --- |
| **Per period** | What each series added up to in each period, produced minus consumed, as stacked bars: produced above the axis, consumed below |
| **Level** | The running total of each series, from 0 before the first period, like a meter reading. The same idea as item levels in a QEL |

- **Series:** by activity, origin type or origin. The 10 largest are shown, and the
  rest are summed into **Others**.
- **Periods:** an hour, day, week, month or year. **Auto** takes the shortest that
  gives at most 120 periods. At most 1,000 periods are given.
- **Intervals** are spread evenly over the time they last. A weekly measurement adds
  a seventh to each day, and a level rises steadily across the week.
- **A level** is plotted where its period ends. Within a period it's drawn as a
  straight line.

Per period shows the net of each series in each period, not consumed and produced
separately. A series that both consumes and produces in the same period shows only
the difference. Balance and the totals charts show both.

## Charts

Over time uses Ocelescope's core charts, so it looks like the rest of Ocelescope:
`BarChart` for periods and `LineChart` for levels. Activities and object types keep
their colours from Ocelescope.

Activity × origin is not a chart but a grid of r4pm components
([`OriginGrid.tsx`](../frontend-modules/ocean/src/features/quantities/parts/OriginGrid.tsx)):
its axes are a few categories, which a table shows better than a plot. That way the
labels are Ocelescope's coloured badges, the totals line up with the rows and
columns, each cell shows consumed and produced, and choosing works with the
keyboard. With many activities, the grid scrolls sideways and keeps the object
types in view.

Known limits of the core charts:

- **Bar labels:** `BarChart` labels up to 24 bars with SI prefixes, so 0.55 reads
  `550m`. This can be mistaken for metres.
- **One series:** `BarChart` colours every bar of a single series by its label. The
  page leaves out the activity colours then, so the bars share one colour.

## Backend

The sums are taken by DuckDB, so the browser never loads all quantities. See
[`backend-modules/ocean/README.md`](../backend-modules/ocean/README.md) for the
endpoints.

## Open questions

- **Splitting the net per period:** should Per period show consumed and produced
  of each series separately, like the totals?
- **Levels per event:** levels are taken at the end of each period. qrpm draws an
  object's level at every event, which is more exact for one object.
