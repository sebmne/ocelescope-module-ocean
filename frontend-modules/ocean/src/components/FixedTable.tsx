import { Box, Table } from "@r4pm/components/ui";
import type { ReactNode } from "react";

interface FixedTableProps {
  /** The columns, with their share of the width in percent: 100 in total. */
  columns: readonly { label: string; width: number }[];
  /** In pixels. Below it, the table scrolls sideways. */
  minWidth?: number;
  /** The rows. */
  children: ReactNode;
}

// A table whose columns keep their width, whatever is in them.
export default function FixedTable({ columns, minWidth = 0, children }: FixedTableProps) {
  return (
    <Box style={{ overflowX: "auto" }}>
      <Table.Root layout="fixed" style={{ minWidth }}>
        <Table.Header>
          <Table.Row>
            {columns.map(({ label, width }) => (
              <Table.ColumnHeaderCell key={label} width={`${width}%`}>
                {label}
              </Table.ColumnHeaderCell>
            ))}
          </Table.Row>
        </Table.Header>
        <Table.Body>{children}</Table.Body>
      </Table.Root>
    </Box>
  );
}
