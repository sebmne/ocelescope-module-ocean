import { OptionPicker } from "@ocelescope/core";
import { useState } from "react";
import type { Direction } from "../../../api/ocean";
import {
  Button,
  CardSelector,
  Dialog,
  DirectionIcon,
  Field,
  Flex,
  SegmentedControl,
  TaxonomyChoice,
  TextField,
  useColorOf,
} from "../../../components";
import { useConfig } from "../ConfigContext";
import {
  activitiesFor,
  attributesFor,
  flowsFor,
  isNameFree,
  originOf,
  originsFor,
} from "../model/choices";
import type { NewFlow } from "../model/draft";
import { chooseActivity, chooseAttribute, progressOf, type SourceForm } from "../model/sourceForm";
import UnitPicker from "./UnitPicker";

const DIRECTIONS = [
  {
    value: "consumed" as const,
    title: "Consumed",
    icon: <DirectionIcon direction="consumed" size={18} />,
  },
  {
    value: "produced" as const,
    title: "Produced",
    icon: <DirectionIcon direction="produced" size={18} />,
  },
];

const option = (value: string) => ({ value, label: value });

interface SourceDialogProps {
  initial: SourceForm;
  onClose: () => void;
}

// Chooses an event attribute as a source, one thing after the other. Every part
// offers only what fits those before, and is shown once they are chosen.
export default function SourceDialog({ initial, onClose }: SourceDialogProps) {
  const { draft, dispatch, catalog, taxonomies } = useConfig();
  const [form, setForm] = useState(initial);
  const activityColor = useColorOf("activity");
  const typeColor = useColorOf("objectType");

  const set = (change: Partial<SourceForm>) => setForm({ ...form, ...change });
  const setNewFlow = (change: Partial<NewFlow>) => set({ newFlow: { ...form.newFlow, ...change } });

  const { activity = "", newFlow } = form;
  const progress = progressOf(form, draft, catalog, taxonomies.resource);
  const flows = activity ? flowsFor(draft, activity, form.id) : [];
  const origins = originsFor(draft, catalog, taxonomies.resource, activity);
  const isTaken = newFlow.name !== "" && !isNameFree(draft, newFlow.name);

  const submit = () => {
    if (!progress.source) return;
    dispatch({ type: "putSource", source: progress.source });
    onClose();
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Content maxWidth="520px" aria-describedby={undefined}>
        <Dialog.Title>Event attribute</Dialog.Title>
        <Flex direction="column" gap="4">
          <Field label="Activity">
            <OptionPicker
              placeholder="Activity"
              sort="name"
              counts={false}
              bars={false}
              options={activitiesFor(draft, catalog, form.id).map((name) => ({
                ...option(name),
                color: activityColor(name),
              }))}
              value={form.activity}
              onChange={(chosen) => setForm(chooseActivity(form, chosen))}
            />
          </Field>

          {activity && (
            <Field label="Attribute">
              <OptionPicker
                placeholder="Attribute"
                sort="name"
                counts={false}
                bars={false}
                options={attributesFor(draft, catalog, activity, form.id).map(option)}
                value={form.attribute}
                onChange={(chosen) => setForm(chooseAttribute(form, chosen))}
              />
            </Field>
          )}

          {progress.hasAttribute && (
            <Field label="Direction">
              <CardSelector<Direction | "">
                aria-label="Direction"
                columns={2}
                options={DIRECTIONS}
                value={form.direction ?? ""}
                onValueChange={(direction) => direction && set({ direction })}
              />
            </Field>
          )}

          {progress.hasDirection && (
            <Field label="Flow">
              <Flex direction="column" gap="2">
                {flows.length > 0 && (
                  <SegmentedControl.Root
                    aria-label="New or existing flow"
                    value={form.isNewFlow ? "new" : "existing"}
                    onValueChange={(value) => set({ isNewFlow: value === "new" })}
                  >
                    <SegmentedControl.Item value="new">New</SegmentedControl.Item>
                    <SegmentedControl.Item value="existing">Existing</SegmentedControl.Item>
                  </SegmentedControl.Root>
                )}
                {form.isNewFlow || flows.length === 0 ? (
                  <>
                    <TextField.Root
                      aria-label="Flow name"
                      placeholder="Name"
                      aria-invalid={isTaken}
                      color={isTaken ? "red" : undefined}
                      variant={isTaken ? "soft" : "surface"}
                      value={newFlow.name}
                      onChange={(event) => setNewFlow({ name: event.target.value })}
                    />
                    <Flex gap="2">
                      <Flex flexGrow="3" flexBasis="0" minWidth="0">
                        <TaxonomyChoice
                          label="Type"
                          taxonomy={taxonomies.flows}
                          required
                          value={newFlow.type || null}
                          onChange={(type) => setNewFlow({ type: type ?? "" })}
                        />
                      </Flex>
                      <Flex flexGrow="1" flexBasis="0" minWidth="0">
                        <UnitPicker
                          value={newFlow.unit}
                          onChange={(unit) => setNewFlow({ unit })}
                        />
                      </Flex>
                    </Flex>
                  </>
                ) : (
                  <OptionPicker
                    placeholder="Flow"
                    sort="name"
                    counts={false}
                    bars={false}
                    options={flows.map(({ id, name }) => ({ value: id, label: name.trim() }))}
                    value={form.flowId}
                    onChange={(flowId) => set({ flowId })}
                  />
                )}
              </Flex>
            </Field>
          )}

          {progress.hasFlow && (
            <Field label="Origin">
              <OptionPicker
                // There is nothing to choose between a single one, or none.
                disabled={origins.length <= 1}
                placeholder={origins.length === 0 ? "Dummy" : "Origin"}
                options={origins.map((type) => ({
                  ...option(type),
                  count: catalog.objectCounts.get(type),
                  color: typeColor(type),
                }))}
                value={originOf(origins, form.origin)}
                onChange={(origin) => set({ origin })}
              />
            </Field>
          )}
        </Flex>

        <Flex gap="3" mt="5" justify="end">
          <Button variant="soft" color="gray" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!progress.source} onClick={submit}>
            {form.id === undefined ? "Add" : "Apply"}
          </Button>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}
