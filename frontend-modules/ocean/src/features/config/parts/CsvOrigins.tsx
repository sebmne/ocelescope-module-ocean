import type { CsvFacts } from "../../../api/ocean";
import { Flex, SegmentedControl, Switch, Text } from "../../../components";
import type { CsvSource } from "../model/draft";
import OriginBadge from "./OriginBadge";

type Options = Pick<CsvSource, "unlinked" | "inferOrigin">;

interface CsvOriginsProps {
  facts: CsvFacts;
  options: Options;
  onChange: (change: Partial<Options>) => void;
}

// How the rows of a file get their origin, which is only asked if it has such rows.
export default function CsvOrigins({ facts, options, onChange }: CsvOriginsProps) {
  if (facts.unlinked === 0 && facts.withoutObject === 0) return null;
  return (
    <Flex align="center" gap="5" wrap="wrap">
      {facts.unlinked > 0 && (
        <Flex align="center" gap="2">
          <Text size="2">Unlinked objects</Text>
          <SegmentedControl.Root
            aria-label="Unlinked objects"
            value={options.unlinked}
            onValueChange={(value) => onChange({ unlinked: value === "dummy" ? "dummy" : "link" })}
          >
            <SegmentedControl.Item value="link">Link</SegmentedControl.Item>
            <SegmentedControl.Item value="dummy">Use dummy</SegmentedControl.Item>
          </SegmentedControl.Root>
        </Flex>
      )}
      {facts.withoutObject > 0 && (
        <Text as="label" size="2">
          <Flex align="center" gap="2">
            <Switch
              checked={options.inferOrigin}
              onCheckedChange={(inferOrigin) => onChange({ inferOrigin })}
            />
            Infer missing origins
          </Flex>
        </Text>
      )}
    </Flex>
  );
}

// How many quantities of a file have their origin at objects of each type.
export function CsvOriginBadges({ facts }: { facts: CsvFacts }) {
  const totals = new Map<string | null, number>();
  for (const { objectType, quantities } of facts.origins) {
    totals.set(objectType, (totals.get(objectType) ?? 0) + quantities);
  }
  return (
    <Flex gap="3" wrap="wrap">
      {[...totals].map(([objectType, quantities]) => (
        <OriginBadge key={objectType ?? ""} objectType={objectType} quantities={quantities} />
      ))}
    </Flex>
  );
}
