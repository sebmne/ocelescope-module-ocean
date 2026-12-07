import { ArrowRightIcon } from "lucide-react";
import { FixedTable, Flex, Section, Table, Text, TypeBadge } from "../../../components";
import { formatCount } from "../../../lib/format";
import { flattenTaxonomy } from "../../../lib/taxonomy";
import { unitLabel } from "../../../lib/units";
import { useConfig } from "../ConfigContext";
import { removedFlows, toClassChanges } from "../model/requests";
import OriginBadge from "../parts/OriginBadge";

const COLUMNS = [
  { label: "Flow", width: 20 },
  { label: "Type", width: 30 },
  { label: "Unit", width: 12 },
  { label: "New quantities", width: 14 },
  { label: "Origin", width: 24 },
];

// The classes that change.
function ClassChanges() {
  const { draft, taxonomies } = useConfig();
  const { events = {}, objects = {} } = toClassChanges(draft);
  const labels = new Map(
    [...flattenTaxonomy(taxonomies.objects), ...flattenTaxonomy(taxonomies.events)].map(
      ({ path, fullLabel }) => [path, fullLabel],
    ),
  );
  const changes = [
    ...Object.entries(objects).map((change) => ["objectType", ...change] as const),
    ...Object.entries(events).map((change) => ["activity", ...change] as const),
  ];
  if (changes.length === 0) return null;
  return (
    <Section title="Classes">
      <Flex gap="4" wrap="wrap">
        {changes.map(([scope, name, path]) => (
          <Flex key={`${scope} ${name}`} align="center" gap="1">
            <TypeBadge scope={scope} name={name} />
            <ArrowRightIcon size={14} aria-label="becomes" />
            <Text size="2">{path === null ? "None" : labels.get(path)}</Text>
          </Flex>
        ))}
      </Flex>
    </Section>
  );
}

// What saving will do: the classes that change, and the flows, with how many
// quantities each gets, and where.
export default function ReviewStep() {
  const { draft, taxonomies, units, check } = useConfig();
  const origins = check.status === "done" ? check.result.origins : [];
  const types = new Map(
    flattenTaxonomy(taxonomies.flows).map(({ path, fullLabel }) => [path, fullLabel]),
  );

  return (
    <>
      <ClassChanges />
      <Section title="Flows">
        <FixedTable columns={COLUMNS} minWidth={760}>
          {draft.flows.map(({ id, name, type, unit, saved }) => {
            const added = origins.filter((origin) => origin.flow === name.trim());
            const total = added.reduce((sum, { quantities }) => sum + quantities, 0);
            return (
              <Table.Row key={id} align="center">
                <Table.RowHeaderCell style={{ overflowWrap: "anywhere" }}>
                  <Flex align="center" gap="1" wrap="wrap">
                    {saved && saved.name !== name.trim() && (
                      <>
                        <Text color="gray">{saved.name}</Text>
                        <ArrowRightIcon size={14} aria-label="renamed to" />
                      </>
                    )}
                    {name}
                  </Flex>
                </Table.RowHeaderCell>
                <Table.Cell style={{ overflowWrap: "anywhere" }}>{types.get(type)}</Table.Cell>
                <Table.Cell>
                  <Flex align="center" gap="1" wrap="wrap">
                    {saved && saved.unit !== unit && (
                      <>
                        <Text color="gray">{unitLabel(units, saved.unit)}</Text>
                        <ArrowRightIcon size={14} aria-label="becomes" />
                      </>
                    )}
                    {unitLabel(units, unit)}
                  </Flex>
                </Table.Cell>
                <Table.Cell>{total > 0 && formatCount(total)}</Table.Cell>
                <Table.Cell>
                  <Flex gap="1" wrap="wrap">
                    {added.map(({ objectType, quantities }) => (
                      <OriginBadge
                        key={objectType ?? ""}
                        objectType={objectType}
                        quantities={quantities}
                      />
                    ))}
                  </Flex>
                </Table.Cell>
              </Table.Row>
            );
          })}
          {removedFlows(draft).map((name) => (
            <Table.Row key={`removed ${name}`} align="center">
              <Table.RowHeaderCell style={{ overflowWrap: "anywhere" }}>
                <Text color="red">
                  <del>{name}</del>
                </Text>
              </Table.RowHeaderCell>
              <Table.Cell colSpan={COLUMNS.length - 1} />
            </Table.Row>
          ))}
        </FixedTable>
      </Section>
    </>
  );
}
