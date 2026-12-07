# The sOCEL format

An sOCEL is an OCEL with **flows** and **classes**. The flows are close to the
quantity operations of a QEL: they are a function `q: E × O × F → ℝ`, which gives
each event, object and flow a quantity.

## Tables

| Table | Columns |
| --- | --- |
| `flows` | `socel:flow` (name), `socel:flow_type`, `socel:unit` |
| `flow_quantities` | `ocel:eid`, `ocel:oid`, `socel:flow`, `socel:quantity` |
| `event_classes` (optional) | `ocel:activity`, `socel:class` |
| `object_classes` (optional) | `ocel:type`, `socel:class` |

## Rules

- **Event and origin:** the event causes the flow, and the object is its origin,
  where it happens. The origin can be a dummy object (see
  [Adding quantities](adding-quantities.md#dummy-objects)).
- **Sign:** a negative quantity means the event **consumes** the flow, and a positive
  one means it **produces** it.
- **One quantity per combination:** an event, object and flow have at most one row.
  Without a row, the quantity is 0.
- **Flows:** every quantity is finite and belongs to a defined flow. A flow has a
  unique name, a type and a unit.
- **Flow type:** a class of the flow taxonomy, of any level.
- **Classes:** an activity or object type has at most one class. Without a row, it
  has none.

## Taxonomies

Classes form trees of any depth. A log stores the **path** of a class: the keys from
its root down to it, separated by dots. Water, for example, is
`material.auxiliary.fluid.water`. Config shows the labels instead, such as
`Material.Auxiliary.Fluid.Water`.

| Of | Classes |
| --- | --- |
| Events | `op` Operation |
| Objects | `hu` Handling Unit, `pr` Process Resource |
| Flows | The tree below |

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

Object types in the class `pr` or one of its subclasses are the **process
resources**. Only they can be origins (see
[Adding quantities](adding-quantities.md#process-resources)).

**Changing them:** the trees are defined in
[`domain/taxonomy.py`](../backend-modules/ocean/src/ocelescope_module_ocean/domain/taxonomy.py).
To add a class, add a node: the API, the checks and Config follow the tree.
Changing a key makes logs that use it invalid.

## Units

A flow is given one of these units, in this order:

| Of | Symbols |
| --- | --- |
| Energy | `Wh` `kWh` `MWh` `GWh` `J` `kJ` `MJ` `GJ` |
| Mass | `mg` `g` `kg` `t` |
| Volume | `ml` `l` `m3` |
| Length and area | `m` `km` `m2` |
| Count | `pcs` |

- **Spelling:** a log stores the symbol as plain text, such as `m3`. Config shows
  it as m³.
- **Other units:** a log with units that aren't on the list can be opened. Its flows
  keep them until they get another unit, which must come from the list.
- **Changing a unit:** this only changes what the quantities are measured in. They
  aren't converted.

**Changing them:** the list is defined in
[`domain/units.py`](../backend-modules/ocean/src/ocelescope_module_ocean/domain/units.py).
To add a unit, add it there.

## Checks of a log

A log is checked for these rules whenever it is read as an sOCEL, in `SOCEL.validate`
([`adapters/extension.py`](../backend-modules/ocean/src/ocelescope_module_ocean/adapters/extension.py)).

- **Events and objects aren't checked:** the host's filters remove events and
  objects but keep the rows of extension tables. Edits drop rows whose event or
  object is gone.
- **Never empty:** the host doesn't export empty tables, so OCEAn never saves an
  sOCEL without quantities.
- **No keys:** the host exports extension tables without primary or foreign keys.
  The rules above are checked by OCEAn instead.
- **Earlier formats:** logs of the earlier sOCEL format aren't recognised or
  converted.
