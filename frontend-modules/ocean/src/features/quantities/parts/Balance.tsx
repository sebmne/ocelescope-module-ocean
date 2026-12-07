import type { ReactNode } from "react";
import { Card, DirectionIcon, Flex, Grid, Text } from "../../../components";
import { formatCount, formatSigned } from "../../../lib/format";
import type { Totals } from "../model/matrix";

function Tile({ label, value, icon }: { label: string; value: string; icon?: ReactNode }) {
  return (
    <Card>
      <Flex direction="column" gap="1">
        <Flex align="center" gap="2">
          {icon}
          <Text size="2" color="gray">
            {label}
          </Text>
        </Flex>
        <Text size="6" weight="medium" style={{ fontVariantNumeric: "tabular-nums" }}>
          {value}
        </Text>
      </Flex>
    </Card>
  );
}

// What the scope consumed and produced, and both together.
export default function Balance({ totals, unit }: { totals: Totals; unit: string }) {
  const { consumed, produced, quantities } = totals;
  return (
    <Grid columns={{ initial: "2", md: "4" }} gap="3">
      <Tile
        label="Consumed"
        value={`${formatSigned(consumed)} ${unit}`}
        icon={<DirectionIcon direction="consumed" size={14} />}
      />
      <Tile
        label="Produced"
        value={`${formatSigned(produced)} ${unit}`}
        icon={<DirectionIcon direction="produced" size={14} />}
      />
      <Tile label="Net" value={`${formatSigned(consumed + produced)} ${unit}`} />
      <Tile label="Quantities" value={formatCount(quantities)} />
    </Grid>
  );
}
