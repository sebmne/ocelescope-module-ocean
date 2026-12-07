import { OptionPicker } from "@ocelescope/core";
import { CalendarRangeIcon, CircleDotIcon } from "lucide-react";
import { useState } from "react";
import type { CsvForm as CsvFormat } from "../../../api/ocean";
import {
  Button,
  CardSelector,
  Dialog,
  Field,
  FilePicker,
  Flex,
  Grid,
  RemoveButton,
  Spinner,
  Text,
  TypeBadge,
} from "../../../components";
import { errorMessage } from "../../../lib/errors";
import { classLabel } from "../../../lib/taxonomy";
import { useConfig } from "../ConfigContext";
import { useCheck } from "../data/useCheck";
import { useCsvFile, useCsvFlows } from "../data/useCsv";
import {
  type CsvForm,
  chooseColumn,
  chooseFile,
  columnsFor,
  csvIssues,
  csvProgressOf,
  draftWithCsv,
  FIELDS,
  isOptional,
} from "../model/csvForm";
import CheckIssues, { FIELD_LABELS } from "./CheckIssues";
import CsvFlows from "./CsvFlows";
import CsvOrigins, { CsvOriginBadges } from "./CsvOrigins";
import CsvPreview from "./CsvPreview";

const FORMATS = [
  { value: "event" as const, title: "Event", icon: <CircleDotIcon size={18} /> },
  { value: "interval" as const, title: "Interval", icon: <CalendarRangeIcon size={18} /> },
];

const ErrorText = ({ error }: { error: unknown }) => (
  <Text size="2" color="red" role="alert">
    {errorMessage(error)}
  </Text>
);

interface CsvDialogProps {
  initial: CsvForm;
  onClose: () => void;
}

// Matches a CSV file with the log, one thing after the other: its format, columns
// and flows. The draft with the file is checked before it is added, and only then
// changed.
export default function CsvDialog({ initial, onClose }: CsvDialogProps) {
  const { log, draft, dispatch, catalog, taxonomies } = useConfig();
  const { resource } = taxonomies;
  const [form, setForm] = useState(initial);
  const reading = useCsvFile();
  const set = (change: Partial<CsvForm>) => setForm((current) => ({ ...current, ...change }));

  const { file, format, resources } = form;
  const { hasColumns } = csvProgressOf(form, draft, undefined);
  const found = useCsvFlows(file, hasColumns ? form.columns.flow : undefined);
  const names = found.data?.map(({ name }) => name);
  const { hasFormat, choice } = csvProgressOf(form, draft, names);

  const tried = choice && draftWithCsv(draft, catalog, resource, choice);
  const { check, latest } = useCheck(log, tried, catalog, resource);
  const facts = choice && latest?.csv;
  const issues = check.status === "done" ? csvIssues(check.result.issues) : [];
  const hasOrigins = check.status === "done" && issues.length === 0;
  // Something else in the draft can keep it from being checked; saving needs a check.
  const canAdd =
    choice !== undefined &&
    (check.status === "idle" || (hasOrigins && (facts?.origins.length ?? 0) > 0));

  const submit = () => {
    if (!choice) return;
    dispatch({ type: "putCsv", csv: choice, resource });
    onClose();
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Content maxWidth="880px" aria-describedby={undefined}>
        <Dialog.Title>CSV file</Dialog.Title>
        <Flex direction="column" gap="4">
          <Field label="File">
            <FilePicker
              label="Choose or drop"
              accept=".csv,text/csv"
              fileName={file?.fileName}
              loading={reading.isPending}
              onChange={(chosen) =>
                reading.mutate(chosen, {
                  onSuccess: (csv) => setForm((current) => chooseFile(current, csv)),
                })
              }
            />
            {reading.error && <ErrorText error={reading.error} />}
            {file && <CsvPreview file={file} />}
          </Field>

          {file && (
            <Field label="Format">
              <CardSelector<CsvFormat | "">
                aria-label="Format"
                columns={2}
                options={FORMATS}
                value={format ?? ""}
                onValueChange={(chosen) => chosen && set({ format: chosen })}
              />
            </Field>
          )}

          {hasFormat && format && (
            <Field label="Columns">
              <Grid columns={{ initial: "2", sm: String(FIELDS[format].length) }} gap="2">
                {FIELDS[format].map((field) => (
                  <Field
                    key={field}
                    label={
                      isOptional(format, field)
                        ? `${FIELD_LABELS[field]} (optional)`
                        : FIELD_LABELS[field]
                    }
                  >
                    <OptionPicker
                      placeholder={isOptional(format, field) ? "None" : "Column"}
                      sort="name"
                      counts={false}
                      bars={false}
                      options={columnsFor(form, field).map((column) => ({
                        value: column,
                        label: column,
                      }))}
                      value={form.columns[field]}
                      onChange={(column) => setForm(chooseColumn(form, field, column))}
                    />
                  </Field>
                ))}
              </Grid>
            </Field>
          )}

          {hasColumns && (
            <Field label="Flows">
              {found.isPending && <Spinner aria-label="Reading flows" />}
              {found.error && <ErrorText error={found.error} />}
              {found.data && (
                <CsvFlows form={form} flows={found.data} onChange={(flows) => set({ flows })} />
              )}
            </Field>
          )}

          {choice && (
            <Field label="Origins">
              <Flex direction="column" gap="3">
                {facts && <CsvOrigins facts={facts} options={form} onChange={set} />}
                {resources.map((type) => (
                  <Flex key={type} align="center" gap="3">
                    <TypeBadge scope="objectType" name={type} />
                    <Text size="2">{classLabel(taxonomies.objects, resource)}</Text>
                    <RemoveButton
                      label={`Remove ${type}`}
                      onClick={() =>
                        set({ resources: resources.filter((other) => other !== type) })
                      }
                    />
                  </Flex>
                ))}
                {facts && hasOrigins && <CsvOriginBadges facts={facts} />}
                <CheckIssues
                  check={check}
                  onMakeResource={(type) => set({ resources: [...resources, type] })}
                />
              </Flex>
            </Field>
          )}
        </Flex>

        <Flex gap="3" mt="5" justify="end">
          <Button variant="soft" color="gray" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!canAdd} onClick={submit}>
            {initial.file ? "Apply" : "Add"}
          </Button>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}
