import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ListChecksIcon,
  SaveIcon,
  ShapesIcon,
  SparklesIcon,
  WavesIcon,
} from "lucide-react";
import { useState } from "react";
import { Button, Flex, Page, Stepper, Text, TextField } from "../../components";
import { errorMessage } from "../../lib/errors";
import { useConfig } from "./ConfigContext";
import { useSave } from "./data/useSave";
import { resourceTypes } from "./model/choices";
import { isReady } from "./model/status";
import ClassesStep from "./steps/ClassesStep";
import FlowsStep from "./steps/FlowsStep";
import ReviewStep from "./steps/ReviewStep";

const STEPS = [ClassesStep, FlowsStep, ReviewStep];
const REVIEW = STEPS.length - 1;

// Leads through the steps. The last one opens once everything before it fits.
export default function ConfigWizard({ onSaved }: { onSaved: () => void }) {
  const { log, draft, catalog, taxonomies, check } = useConfig();
  const { resource } = taxonomies;
  const { create, save, isSaving, error } = useSave(log.id, draft, catalog, resource);
  // The classes of an sOCEL are chosen already.
  const [chosen, setChosen] = useState(log.isSocel ? 1 : 0);
  const [name, setName] = useState(`${log.name} (sOCEL)`);

  const ready = isReady(draft, catalog, resource, log.isSocel, check);
  // What was ready may no longer be, e.g. after the log changed.
  const current = chosen === REVIEW && !ready ? REVIEW - 1 : chosen;
  const CurrentStep = STEPS[current];

  // What fails is shown through `error`.
  const submit = () => (log.isSocel ? save() : create(name)).then(onSaved).catch(() => undefined);

  return (
    <Page
      title="Config"
      actions={
        <Stepper
          current={current}
          onChange={setChosen}
          steps={[
            {
              label: "Classes",
              icon: <ShapesIcon size={16} />,
              isDone: resourceTypes(draft, resource).length > 0,
              isLocked: false,
            },
            { label: "Flows", icon: <WavesIcon size={16} />, isDone: ready, isLocked: false },
            {
              label: "Review",
              icon: <ListChecksIcon size={16} />,
              isDone: false,
              isLocked: !ready,
            },
          ]}
        />
      }
    >
      <CurrentStep />
      {error && current === REVIEW && (
        <Text size="2" color="red" role="alert">
          {errorMessage(error)}
        </Text>
      )}
      <Flex justify="between" gap="3" wrap="wrap">
        <Button
          variant="soft"
          color="gray"
          disabled={current === 0}
          onClick={() => setChosen(current - 1)}
        >
          <ArrowLeftIcon size={16} />
          Back
        </Button>
        {current < REVIEW ? (
          <Button
            disabled={current === REVIEW - 1 && !ready}
            onClick={() => setChosen(current + 1)}
          >
            Next
            <ArrowRightIcon size={16} />
          </Button>
        ) : (
          <Flex gap="2">
            {!log.isSocel && (
              <TextField.Root
                aria-label="Name of the new sOCEL"
                value={name}
                onChange={(event) => setName(event.target.value)}
                style={{ width: 320 }}
              />
            )}
            <Button
              loading={isSaving}
              // A spinner alone does not keep it from being clicked again.
              disabled={isSaving || (!log.isSocel && name.trim() === "")}
              onClick={submit}
            >
              {log.isSocel ? <SaveIcon size={16} /> : <SparklesIcon size={16} />}
              {log.isSocel ? "Save" : "Create sOCEL"}
            </Button>
          </Flex>
        )}
      </Flex>
    </Page>
  );
}
