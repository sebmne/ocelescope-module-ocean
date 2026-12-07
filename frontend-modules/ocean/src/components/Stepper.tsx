import { Button, Flex } from "@r4pm/components/ui";
import { CheckIcon } from "lucide-react";
import type { ReactNode } from "react";

export interface Step {
  label: string;
  icon: ReactNode;
  isDone: boolean;
  /** Whether it cannot be opened yet. */
  isLocked: boolean;
}

interface StepperProps {
  steps: readonly Step[];
  current: number;
  onChange: (step: number) => void;
}

// The steps in their order: which are done, which is open, and which have to wait.
export default function Stepper({ steps, current, onChange }: StepperProps) {
  return (
    <Flex asChild gap="2" wrap="wrap">
      <nav aria-label="Steps">
        {steps.map(({ label, icon, isDone, isLocked }, index) => (
          <Button
            key={label}
            variant={index === current ? "solid" : "soft"}
            color={index === current ? undefined : "gray"}
            aria-current={index === current ? "step" : undefined}
            disabled={isLocked}
            onClick={() => onChange(index)}
          >
            {isDone && index !== current ? <CheckIcon size={16} aria-label="Done" /> : icon}
            {label}
          </Button>
        ))}
      </nav>
    </Flex>
  );
}
