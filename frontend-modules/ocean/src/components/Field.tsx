import { Flex, Text } from "@r4pm/components/ui";
import type { ReactNode } from "react";

interface FieldProps {
  label: string;
  children: ReactNode;
}

// A labelled part of a form.
export default function Field({ label, children }: FieldProps) {
  return (
    <Flex role="group" aria-label={label} direction="column" gap="1" flexGrow="1" minWidth="0">
      <Text size="2" weight="medium" aria-hidden>
        {label}
      </Text>
      {children}
    </Flex>
  );
}
