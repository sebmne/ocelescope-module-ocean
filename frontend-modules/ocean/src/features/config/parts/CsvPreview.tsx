import { FixedTable, Table } from "../../../components";
import type { CsvFile } from "../model/draft";

// The first rows of a CSV file. Long values are cut off, and shown in full on hover.
export default function CsvPreview({ file }: { file: CsvFile }) {
  const { columns, rows } = file;
  return (
    <FixedTable
      columns={columns.map((label) => ({ label, width: 100 / columns.length }))}
      minWidth={columns.length * 120}
    >
      {rows.map((row, index) => (
        <Table.Row key={index}>
          {columns.map((column, position) => (
            <Table.Cell
              key={column}
              title={row[position]}
              style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            >
              {row[position]}
            </Table.Cell>
          ))}
        </Table.Row>
      ))}
    </FixedTable>
  );
}
