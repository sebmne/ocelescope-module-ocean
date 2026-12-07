import { Badge, Flex, TypeBadge } from "../../../components";
import { formatCount } from "../../../lib/format";

interface OriginBadgeProps {
  /** Null for a dummy object. */
  objectType: string | null;
  quantities?: number;
}

// An origin. A dummy object stands out, as it means that no resource is known.
export default function OriginBadge({ objectType, quantities }: OriginBadgeProps) {
  return (
    <Flex align="center" gap="1" minWidth="0">
      {objectType === null ? (
        <Badge size="2" color="amber">
          Dummy
        </Badge>
      ) : (
        <TypeBadge scope="objectType" name={objectType} />
      )}
      {quantities !== undefined && formatCount(quantities)}
    </Flex>
  );
}
