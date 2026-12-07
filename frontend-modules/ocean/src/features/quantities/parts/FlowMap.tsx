import type { FlowTotals, TaxonomyNode } from "../../../api/ocean";
import { Badge, Card, DirectionIcon, Flex, Grid, Text } from "../../../components";
import { formatCount, formatShare } from "../../../lib/format";
import { dummyShare, groupFlows } from "../model/flows";
import { directionsOf } from "../model/matrix";

interface FlowMapProps {
  flows: readonly FlowTotals[];
  taxonomy: readonly TaxonomyNode[];
  unitOf: (unit: string) => string;
  chosen: string | undefined;
  onChoose: (flow: string) => void;
}

// Which ways a flow moves. Flows are not set against each other by their amounts,
// as their units differ.
function Directions({ totals }: { totals: FlowTotals }) {
  return (
    <Flex gap="1" align="center" style={{ color: "var(--gray-11)" }}>
      {directionsOf(totals).map((direction) => (
        <DirectionIcon key={direction} direction={direction} size={14} />
      ))}
    </Flex>
  );
}

// Every flow, by the root of its type, to choose one.
export default function FlowMap({ flows, taxonomy, unitOf, chosen, onChoose }: FlowMapProps) {
  return (
    <Grid columns={{ initial: "1", sm: "2", lg: "3" }} gap="4">
      {groupFlows(flows, taxonomy).map(({ label, flows: group }) => (
        <Flex key={label ?? ""} direction="column" gap="2">
          <Text size="2" color="gray">
            {label ?? "Other"}
          </Text>
          {group.map((totals) => {
            const { name, unit } = totals.flow;
            const dummies = dummyShare(totals);
            const isChosen = name === chosen;
            return (
              <Card
                key={name}
                size="1"
                asChild
                style={{
                  cursor: "pointer",
                  textAlign: "left",
                  outline: isChosen ? "2px solid var(--accent-9)" : undefined,
                }}
              >
                <button type="button" aria-pressed={isChosen} onClick={() => onChoose(name)}>
                  <Flex direction="column" gap="1">
                    <Flex justify="between" gap="2" align="center">
                      <Flex gap="2" align="center" minWidth="0">
                        <Directions totals={totals} />
                        <Text size="2" weight="medium" truncate title={name}>
                          {name}
                        </Text>
                      </Flex>
                      <Flex gap="2" align="center" flexShrink="0">
                        {dummies > 0 && <Badge color="amber">Dummy {formatShare(dummies)}</Badge>}
                        <Text size="1" color="gray">
                          {formatCount(totals.quantities)} · {unitOf(unit)}
                        </Text>
                      </Flex>
                    </Flex>
                  </Flex>
                </button>
              </Card>
            );
          })}
        </Flex>
      ))}
    </Grid>
  );
}
