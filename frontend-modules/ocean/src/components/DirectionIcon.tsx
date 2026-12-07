import { ArrowDownToLineIcon, ArrowUpFromLineIcon } from "lucide-react";
import type { Direction } from "../api/ocean";

// Into the event, which consumes, or out of it, as it produces. The same
// everywhere a direction is shown.
export default function DirectionIcon({
  direction,
  size = 16,
}: {
  direction: Direction;
  size?: number;
}) {
  return direction === "consumed" ? (
    <ArrowDownToLineIcon size={size} aria-label="Consumed" style={{ flexShrink: 0 }} />
  ) : (
    <ArrowUpFromLineIcon size={size} aria-label="Produced" style={{ flexShrink: 0 }} />
  );
}
