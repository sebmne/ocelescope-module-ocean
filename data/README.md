# Default logs and examples

`event_logs.json` lists the logs the app offers. It is read once, so restart the
backend after changing it.

| Log | File |
| --- | --- |
| Hinge Production (sOCEL) | `hinge_production_socel.db` |
| Container Logistics (synthetic sustainability data) | `container_logistics_sustainability.db` |
| Container Logistics | `container_logistics.db` ([source](https://zenodo.org/records/18373888)) |

The tables of flows, quantities and classes in the Hinge log have primary keys and
required values. They have no foreign keys: the host cannot load a `.db` file with
any.

## Configuring an sOCEL

The second log is a plain OCEL to try the configuration with.
**Its sustainability data, and that in the CSV files, is synthetic: nothing was
measured.** `scripts/container_logistics_example.py` creates it and states the
assumptions. Events, objects, relations and times are those of the original log.

Attributes and files hold different flows, so they can all be added to one log.

1. **Classes:** make Forklift, Truck and Vehicle process resources, and for example
   Container and Handling Unit handling units. The CSV files need the resources.
2. **Flows:** add the attributes below, each with its flow. Add the file
   `flow_records/container_logistics_events.csv`, where its format and columns are
   found, and give its flows a type and unit.
3. **Review:** check where the quantities go, and create the sOCEL.
4. **Second file:** one can be added at a time. Add
   `flow_records/container_logistics_intervals.csv` to the new sOCEL, and save.
   Adding it twice is refused, as its intervals are there already.

### Attributes

| Attribute | Activity | Flow type | Unit | Direction | Origin |
| --- | --- | --- | --- | --- | --- |
| `diesel_l` | Drive to Terminal | Fuel | l | Consumed | Truck |
| `co2_kg` | Drive to Terminal | Emission | kg | Produced | Truck |
| `stretch_film_kg` | Load Truck | Plastic | kg | Consumed | Truck |
| `cardboard_kg` | Collect Goods | Cardboard | kg | Consumed | Dummy: no resource |

### Event-linked CSV

`event,object,flow,quantity`, with 20 rows per flow. Each shows another way to the
origin:

| Flow | Type | Unit | Object in the file | Origin |
| --- | --- | --- | --- | --- |
| `grease` | Grease | kg | Forklift, related to the event | Forklift |
| `used_oil` (produced) | Oil | l | Truck, related to the event | Truck |
| `coolant` | Coolant | l | Truck, not related to the event | Link: truck. Use dummy: dummy |
| `engine_oil` | Oil | l | None; the event has one resource | Truck, if origins are inferred |
| `lashing_straps` | Plastic | kg | None; the event has two resources | Dummy |
| `stickers` | Sticker | kg | None; the event has no resource | Dummy |

### Interval-linked CSV

`object,flow,start,end,quantity`. Every row becomes a dummy event.

| Flow | Type | Unit | Rows |
| --- | --- | --- | --- |
| `electricity` | Electricity | kWh | 198: every forklift and week, consumed |
| `tyre_abrasion` | Emission | kg | 96: every truck and month with trips, produced |
