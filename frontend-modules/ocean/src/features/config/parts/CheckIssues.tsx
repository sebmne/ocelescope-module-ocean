import type { CsvField, RowIssue, RowIssueKind } from "../../../api/ocean";
import {
  Button,
  Callout,
  FixedTable,
  Flex,
  Spinner,
  Table,
  Text,
  TypeBadge,
} from "../../../components";
import { errorMessage } from "../../../lib/errors";
import { formatCount } from "../../../lib/format";
import { classLabel } from "../../../lib/taxonomy";
import { useConfig } from "../ConfigContext";
import { AFFECTED, issueFields } from "../model/csvForm";
import type { CheckState } from "../model/status";

const LABELS: Record<RowIssueKind, string> = {
  missing_event: "No event",
  unknown_event: "Unknown event",
  missing_object: "No object",
  unknown_object: "Unknown object",
  not_a_resource: "Not a process resource",
  missing_flow: "No flow",
  invalid_quantity: "Invalid quantity",
  invalid_interval: "Invalid interval",
  repeated_interval: "Repeated interval",
  duplicate_quantity: "Duplicate quantity",
};

export const FIELD_LABELS: Record<CsvField, string> = {
  event: "Event",
  object: "Object",
  flow: "Flow",
  quantity: "Quantity",
  start: "Start",
  end: "End",
};

interface IssueTableProps {
  issues: readonly RowIssue[];
  onMakeResource: (objectType: string) => void;
}

// Every issue with some of its rows. What is wrong in them is red.
function IssueTable({ issues, onMakeResource }: IssueTableProps) {
  const { taxonomies } = useConfig();
  const fields = issueFields(issues);
  const columns = [
    { label: "Problem", width: 28 },
    { label: "Row", width: 10 },
    ...fields.map((field) => ({ label: FIELD_LABELS[field], width: 62 / fields.length })),
  ];
  return (
    <FixedTable columns={columns} minWidth={240 + fields.length * 110}>
      {issues.map(({ kind, rows, examples, objectType }) =>
        examples.map(({ row, values }, index) => (
          <Table.Row key={`${kind} ${objectType} ${row} ${values.event} ${values.flow}`}>
            {index === 0 && (
              <Table.RowHeaderCell rowSpan={examples.length}>
                <Flex direction="column" align="start" gap="2">
                  <Text color="red">
                    {LABELS[kind]} ({formatCount(rows)})
                  </Text>
                  {objectType !== null && (
                    <Flex align="center" gap="2" wrap="wrap">
                      <TypeBadge scope="objectType" name={objectType} />
                      <Button size="1" variant="soft" onClick={() => onMakeResource(objectType)}>
                        {classLabel(taxonomies.objects, taxonomies.resource)}
                      </Button>
                    </Flex>
                  )}
                </Flex>
              </Table.RowHeaderCell>
            )}
            <Table.Cell>{row}</Table.Cell>
            {fields.map((field) => (
              <Table.Cell
                key={field}
                style={{
                  overflowWrap: "anywhere",
                  background: AFFECTED[kind].includes(field) ? "var(--red-a3)" : undefined,
                }}
              >
                {values[field]}
              </Table.Cell>
            ))}
          </Table.Row>
        )),
      )}
    </FixedTable>
  );
}

interface CheckIssuesProps {
  check: CheckState;
  onMakeResource: (objectType: string) => void;
}

// What keeps the sources from being added, as soon as they are chosen. An object
// type can be made a process resource right here.
export default function CheckIssues({ check, onMakeResource }: CheckIssuesProps) {
  if (check.status === "pending") return <Spinner aria-label="Checking" />;
  if (check.status === "failed") {
    return (
      <Callout.Root color="red" role="alert">
        <Callout.Text>{errorMessage(check.error)}</Callout.Text>
      </Callout.Root>
    );
  }
  if (check.status !== "done" || check.result.issues.length === 0) return null;
  return (
    <div role="alert">
      <IssueTable issues={check.result.issues} onMakeResource={onMakeResource} />
    </div>
  );
}
