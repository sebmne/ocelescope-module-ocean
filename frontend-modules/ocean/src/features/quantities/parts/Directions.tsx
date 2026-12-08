import { DirectionIcon, Flex } from "../../../components";

// The ways something moves, by their icons.
export default function Directions({
  directions,
}: {
  directions: readonly ("consumed" | "produced")[];
}) {
  return (
    <Flex gap="1" align="center" style={{ color: "var(--gray-11)" }}>
      {directions.map((direction) => (
        <DirectionIcon key={direction} direction={direction} size={14} />
      ))}
    </Flex>
  );
}
