import { OptionPicker } from "@ocelescope/core";
import type { CsvFlow } from "../../../api/ocean";
import { Badge, FixedTable, Flex, Table, TaxonomyChoice, Text } from "../../../components";
import { formatCount } from "../../../lib/format";
import { flattenTaxonomy } from "../../../lib/taxonomy";
import { unitLabel } from "../../../lib/units";
import { useConfig } from "../ConfigContext";
import { isNameFree } from "../model/choices";
import { type CsvForm, type FlowMatch, matchesFor, matchOf } from "../model/csvForm";
import UnitPicker from "./UnitPicker";

const COLUMNS = [
  { label: "In file", width: 23 },
  { label: "Flow", width: 27 },
  { label: "Type", width: 34 },
  { label: "Unit", width: 16 },
];

// The value of a new flow among the ids of those there are.
const NEW = "new";

interface CsvFlowsProps {
  form: CsvForm;
  flows: readonly CsvFlow[];
  onChange: (flows: CsvForm["flows"]) => void;
}

// Matches the flows in a file with those there are, or makes them new ones. Only
// new ones need a type and a unit.
export default function CsvFlows({ form, flows, onChange }: CsvFlowsProps) {
  const { draft, taxonomies, units } = useConfig();
  const types = new Map(
    flattenTaxonomy(taxonomies.flows).map(({ path, fullLabel }) => [path, fullLabel]),
  );
  const existing = matchesFor(draft).map((flow) => ({
    value: flow.id,
    label: flow.name.trim(),
    group: { label: "Existing" },
  }));

  const row = ({ name, rows }: CsvFlow) => {
    const match = matchOf(form, draft, name);
    const flow = typeof match === "string" ? draft.flows.find(({ id }) => id === match) : match;
    const isNew = typeof match === "object";
    const set = (change: Partial<FlowMatch>) => {
      const before = form.flows.get(name) ?? { type: "", unit: "" };
      onChange(new Map([...form.flows, [name, { ...before, ...change }]]));
    };
    const options = isNameFree(draft, name)
      ? [{ value: NEW, label: name, group: { label: "New" } }, ...existing]
      : existing;
    return (
      <Table.Row key={name} align="center">
        <Table.RowHeaderCell style={{ overflowWrap: "anywhere" }}>
          <Flex align="center" gap="2" wrap="wrap">
            {name}
            <Badge color="gray">{formatCount(rows)}</Badge>
          </Flex>
        </Table.RowHeaderCell>
        <Table.Cell>
          <OptionPicker
            placeholder="Flow"
            sort="name"
            counts={false}
            bars={false}
            disabled={options.length === 1 && match !== undefined}
            options={options}
            value={typeof match === "object" ? NEW : match}
            onChange={(chosen) => chosen && set({ flowId: chosen === NEW ? null : chosen })}
          />
        </Table.Cell>
        <Table.Cell style={{ overflowWrap: "anywhere" }}>
          {isNew ? (
            <TaxonomyChoice
              label="Type"
              taxonomy={taxonomies.flows}
              required
              invalid={!match.type}
              value={match.type || null}
              onChange={(type) => set({ type: type ?? "" })}
            />
          ) : (
            <Text color="gray">{flow && types.get(flow.type)}</Text>
          )}
        </Table.Cell>
        <Table.Cell>
          {isNew ? (
            <UnitPicker
              value={match.unit}
              invalid={!match.unit}
              onChange={(unit) => set({ unit })}
            />
          ) : (
            <Text color="gray">{flow && unitLabel(units, flow.unit)}</Text>
          )}
        </Table.Cell>
      </Table.Row>
    );
  };

  return (
    <FixedTable columns={COLUMNS} minWidth={780}>
      {flows.map(row)}
    </FixedTable>
  );
}
