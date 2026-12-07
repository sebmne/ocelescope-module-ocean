import { Card, Flex, Heading } from "@r4pm/components/ui";
import type { ReactNode } from "react";

interface SectionProps {
  title: string;
  /** Shown opposite the title. */
  actions?: ReactNode;
  children: ReactNode;
}

export default function Section({ title, actions, children }: SectionProps) {
  return (
    <Card size="3">
      <Flex direction="column" gap="4">
        <Flex align="center" justify="between" gap="3" wrap="wrap">
          <Heading as="h2" size="4">
            {title}
          </Heading>
          {actions}
        </Flex>
        {children}
      </Flex>
    </Card>
  );
}
