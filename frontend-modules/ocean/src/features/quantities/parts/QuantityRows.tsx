import type { RowPage } from "../../../api/ocean";
import { Badge, Button, FixedTable, Flex, Table, Text, TypeBadge } from "../../../components";
import { formatCount, formatSigned } from "../../../lib/format";
import { PAGE_SIZE } from "../data/useQuantities";

const COLUMNS = [
  { label: "Time", width: 18 },
  { label: "Event", width: 34 },
  { label: "Origin", width: 32 },
  { label: "Quantity", width: 16 },
];

interface QuantityRowsProps {
  page: RowPage;
  pageNumber: number;
  unit: string;
  onPage: (page: number) => void;
}

// The quantities behind the totals, in the order of their events.
export default function QuantityRows({ page, pageNumber, unit, onPage }: QuantityRowsProps) {
  const first = (pageNumber - 1) * PAGE_SIZE;
  const last = first + page.rows.length;
  return (
    <Flex direction="column" gap="3">
      <FixedTable columns={COLUMNS} minWidth={680}>
        {page.rows.map((row) => (
          <Table.Row key={`${row.event} ${row.object}`} align="center">
            <Table.Cell>
              <Text size="2" style={{ fontVariantNumeric: "tabular-nums" }}>
                {row.time.replace("T", " ").slice(0, 19)}
              </Text>
            </Table.Cell>
            <Table.Cell>
              <Flex gap="2" align="center" wrap="wrap">
                <TypeBadge scope="activity" name={row.activity} />
                <Text size="1" color="gray" style={{ overflowWrap: "anywhere" }}>
                  {row.event}
                </Text>
              </Flex>
            </Table.Cell>
            <Table.Cell>
              <Flex gap="2" align="center" wrap="wrap">
                {row.isDummy ? (
                  <Badge size="2" color="amber">
                    Dummy
                  </Badge>
                ) : (
                  <TypeBadge scope="objectType" name={row.objectType} />
                )}
                <Text size="1" color="gray" style={{ overflowWrap: "anywhere" }}>
                  {row.object}
                </Text>
              </Flex>
            </Table.Cell>
            <Table.Cell style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
              {formatSigned(row.quantity)} {unit}
            </Table.Cell>
          </Table.Row>
        ))}
      </FixedTable>
      <Flex justify="end" align="center" gap="3">
        <Text size="2" color="gray">
          {page.total === 0
            ? "0"
            : `${formatCount(first + 1)}–${formatCount(last)} of ${formatCount(page.total)}`}
        </Text>
        <Button
          variant="soft"
          color="gray"
          disabled={pageNumber <= 1}
          onClick={() => onPage(pageNumber - 1)}
        >
          Previous
        </Button>
        <Button
          variant="soft"
          color="gray"
          disabled={last >= page.total}
          onClick={() => onPage(pageNumber + 1)}
        >
          Next
        </Button>
      </Flex>
    </Flex>
  );
}
