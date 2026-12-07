import { softBadgeStyle, useColorOf } from "@r4pm/components";
import { Badge } from "@r4pm/components/ui";

interface TypeBadgeProps {
  scope: "activity" | "objectType";
  name: string;
}

// An activity or object type in the colour it has everywhere in Ocelescope.
export default function TypeBadge({ scope, name }: TypeBadgeProps) {
  const colorOf = useColorOf(scope);
  return (
    <Badge
      size="2"
      title={name}
      style={{ ...softBadgeStyle(colorOf(name)), maxWidth: "100%", overflow: "hidden" }}
    >
      <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{name}</span>
    </Badge>
  );
}
