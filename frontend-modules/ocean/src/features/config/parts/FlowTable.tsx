import { FixedTable, RemoveButton, Table, TaxonomyChoice, TextField } from "../../../components";
import { formatCount } from "../../../lib/format";
import { useConfig } from "../ConfigContext";
import { type FlowRow, isUsed } from "../model/draft";
import { flowProblems } from "../model/status";
import UnitPicker from "./UnitPicker";

const COLUMNS = [
  { label: "Name", width: 32 },
  { label: "Type", width: 46 },
  { label: "Unit", width: 22 },
];
const SAVED_COLUMNS = [
  { label: "Name", width: 26 },
  { label: "Type", width: 34 },
  { label: "Unit", width: 15 },
  { label: "Quantities", width: 16 },
  { label: "", width: 9 },
];

// The definitions of the flows. What is missing or wrong is red. A new flow goes
// with its last source, so only those of the log can be removed.
export default function FlowTable() {
  const { log, draft, dispatch, taxonomies } = useConfig();

  const row = (flow: FlowRow) => {
    const { id, saved } = flow;
    const problems = flowProblems(draft, flow);
    const isTaken = problems.has("name");
    return (
      <Table.Row key={id} align="center">
        <Table.Cell>
          <TextField.Root
            aria-label="Flow name"
            aria-invalid={isTaken}
            color={isTaken ? "red" : undefined}
            variant={isTaken ? "soft" : "surface"}
            title={flow.name}
            value={flow.name}
            onChange={(event) =>
              dispatch({ type: "editFlow", id, change: { name: event.target.value } })
            }
          />
        </Table.Cell>
        <Table.Cell>
          <TaxonomyChoice
            label="Type"
            taxonomy={taxonomies.flows}
            required
            invalid={problems.has("type")}
            value={flow.type || null}
            onChange={(type) => dispatch({ type: "editFlow", id, change: { type: type ?? "" } })}
          />
        </Table.Cell>
        <Table.Cell>
          <UnitPicker
            value={flow.unit}
            saved={saved?.unit}
            invalid={problems.has("unit")}
            onChange={(unit) => dispatch({ type: "editFlow", id, change: { unit } })}
          />
        </Table.Cell>
        {log.isSocel && (
          <>
            <Table.Cell>{saved && formatCount(saved.quantities)}</Table.Cell>
            <Table.Cell>
              {saved && (
                <RemoveButton
                  label={`Remove flow ${flow.name}`}
                  disabled={isUsed(draft, flow)}
                  onClick={() => dispatch({ type: "removeFlow", id })}
                />
              )}
            </Table.Cell>
          </>
        )}
      </Table.Row>
    );
  };

  return (
    <FixedTable columns={log.isSocel ? SAVED_COLUMNS : COLUMNS} minWidth={log.isSocel ? 800 : 560}>
      {draft.flows.map(row)}
    </FixedTable>
  );
}
