import { FileSpreadsheetIcon, PencilIcon, TagIcon } from "lucide-react";
import { useState } from "react";
import {
  Badge,
  Button,
  FixedTable,
  Flex,
  IconButton,
  RemoveButton,
  Section,
  Table,
  Text,
  TypeBadge,
} from "../../../components";
import { useConfig } from "../ConfigContext";
import { activitiesFor, originOf, originsFor } from "../model/choices";
import { type CsvForm, csvFormOf, emptyCsvForm } from "../model/csvForm";
import type { AttributeSource } from "../model/draft";
import { emptyForm, formOf, type SourceForm } from "../model/sourceForm";
import { isSourceValid } from "../model/status";
import CheckIssues from "./CheckIssues";
import CsvDialog from "./CsvDialog";
import { CsvOriginBadges } from "./CsvOrigins";
import DirectionIcon from "./DirectionIcon";
import OriginBadge from "./OriginBadge";
import SourceDialog from "./SourceDialog";

const COLUMNS = [
  { label: "Activity", width: 24 },
  { label: "Attribute", width: 22 },
  { label: "Flow", width: 24 },
  { label: "Origin", width: 18 },
  { label: "", width: 12 },
];

// The sources of new quantities: event attributes, and a CSV file.
export default function Sources() {
  const { draft, dispatch, catalog, taxonomies, check } = useConfig();
  const [form, setForm] = useState<SourceForm>();
  const [csvForm, setCsvForm] = useState<CsvForm>();
  const { csv } = draft;
  const facts = check.status === "done" ? check.result.csv : null;
  const names = new Map(draft.flows.map((flow) => [flow.id, flow.name]));

  const row = (source: AttributeSource) => {
    const { id, activity, attribute, direction, flowId } = source;
    const origins = originsFor(draft, catalog, taxonomies.resource, activity);
    const origin = originOf(origins, source.origin);
    const isValid = isSourceValid(draft, catalog, taxonomies.resource, source);
    return (
      <Table.Row key={id} align="center">
        <Table.Cell>
          <TypeBadge scope="activity" name={activity} />
        </Table.Cell>
        <Table.Cell style={{ overflowWrap: "anywhere" }}>{attribute}</Table.Cell>
        <Table.Cell style={{ overflowWrap: "anywhere" }}>
          <Flex align="center" gap="2">
            <DirectionIcon direction={direction} />
            {names.get(flowId)}
          </Flex>
        </Table.Cell>
        <Table.Cell>
          {origin === undefined ? (
            <Badge size="2" color="red">
              Choose
            </Badge>
          ) : (
            <OriginBadge objectType={origin} />
          )}
        </Table.Cell>
        <Table.Cell>
          <Flex align="center" gap="3" justify="end">
            <IconButton
              variant={isValid ? "ghost" : "solid"}
              color={isValid ? "gray" : "red"}
              aria-label={`Edit ${attribute}`}
              onClick={() => setForm(formOf(source))}
            >
              <PencilIcon size={16} />
            </IconButton>
            <RemoveButton
              label={`Remove ${attribute}`}
              onClick={() => dispatch({ type: "removeSource", id })}
            />
          </Flex>
        </Table.Cell>
      </Table.Row>
    );
  };

  return (
    <Section
      title="Sources"
      actions={
        <Flex gap="2">
          <Button
            variant="soft"
            disabled={activitiesFor(draft, catalog).length === 0}
            onClick={() => setForm(emptyForm)}
          >
            <TagIcon size={16} />
            Event attribute
          </Button>
          <Button variant="soft" disabled={csv !== null} onClick={() => setCsvForm(emptyCsvForm)}>
            <FileSpreadsheetIcon size={16} />
            CSV file
          </Button>
        </Flex>
      }
    >
      {draft.attributes.length > 0 && (
        <FixedTable columns={COLUMNS} minWidth={640}>
          {draft.attributes.map(row)}
        </FixedTable>
      )}
      {csv && (
        <Flex align="center" gap="4" px="2">
          <Flex align="center" gap="2" flexGrow="1" minWidth="0">
            <FileSpreadsheetIcon size={16} aria-hidden style={{ flexShrink: 0 }} />
            <Text size="2" weight="medium" truncate title={csv.file.fileName}>
              {csv.file.fileName}
            </Text>
          </Flex>
          {facts && <CsvOriginBadges facts={facts} />}
          <Flex align="center" gap="3">
            <IconButton
              variant="ghost"
              color="gray"
              aria-label="Edit CSV"
              onClick={() => setCsvForm(csvFormOf(csv))}
            >
              <PencilIcon size={16} />
            </IconButton>
            <RemoveButton label="Remove CSV" onClick={() => dispatch({ type: "removeCsv" })} />
          </Flex>
        </Flex>
      )}
      <CheckIssues
        check={check}
        onMakeResource={(name) =>
          dispatch({ type: "classify", kind: "objects", name, path: taxonomies.resource })
        }
      />
      {csvForm && <CsvDialog initial={csvForm} onClose={() => setCsvForm(undefined)} />}
      {form && <SourceDialog initial={form} onClose={() => setForm(undefined)} />}
    </Section>
  );
}
