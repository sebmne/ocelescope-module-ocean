import { Badge, Flex, RemoveButton, TypeBadge } from "../../../components";
import type { Scope, ScopePart } from "../model/scope";

const time = (value: string) => value.replace("T", " ").slice(0, 16);

// What the page is narrowed to, each part to let go of.
export default function ScopeBar({
  scope,
  onWiden,
}: {
  scope: Scope;
  onWiden: (part: ScopePart) => void;
}) {
  const parts = [
    scope.activity && (["activity", <TypeBadge scope="activity" name={scope.activity} />] as const),
    scope.objectType &&
      (["objectType", <TypeBadge scope="objectType" name={scope.objectType} />] as const),
    scope.object && (["object", <Badge size="2">{scope.object}</Badge>] as const),
    scope.period &&
      ([
        "period",
        <Badge size="2" color="gray">
          {time(scope.period.start)} – {time(scope.period.end)}
        </Badge>,
      ] as const),
  ].filter((part) => !!part);
  if (parts.length === 0) return null;
  return (
    <Flex gap="4" wrap="wrap" align="center">
      {parts.map(([part, badge]) => (
        <Flex key={part} align="center" gap="1">
          {badge}
          <RemoveButton label={`Remove ${part}`} onClick={() => onWiden(part)} />
        </Flex>
      ))}
    </Flex>
  );
}
