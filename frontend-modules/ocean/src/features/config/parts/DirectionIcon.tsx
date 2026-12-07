import { ArrowDownToLineIcon, ArrowUpFromLineIcon } from "lucide-react";
import type { Direction } from "../../../api/ocean";

// Into the event, which consumes, or out of it, as it produces.
export default function DirectionIcon({ direction }: { direction: Direction }) {
  return direction === "consumed" ? (
    <ArrowDownToLineIcon size={16} aria-label="Consumed" />
  ) : (
    <ArrowUpFromLineIcon size={16} aria-label="Produced" />
  );
}
