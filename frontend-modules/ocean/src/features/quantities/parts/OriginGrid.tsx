import { CalendarRangeIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { Badge, DirectionIcon, Flex, Text, TypeBadge } from "../../../components";
import { formatCount, formatSigned } from "../../../lib/format";
import { directionsOf, largest, type Matrix, moved, shares, type Totals } from "../model/matrix";
import { AMOUNT, amountTint, CONSUMED, PRODUCED } from "./colors";

interface OriginGridProps {
  matrix: Matrix;
  unit: string;
  onSelect: (choice: { activity?: string; objectType?: string }) => void;
}

const describe = ({ consumed, produced, quantities }: Totals, unit: string) =>
  `Consumed ${formatSigned(consumed)} ${unit}\nProduced ${formatSigned(produced)} ${unit}\n` +
  `${formatCount(quantities)} quantities`;

// A button that looks like what it holds.
const plain: CSSProperties = {
  all: "unset",
  boxSizing: "border-box",
  cursor: "pointer",
  minWidth: 0,
};

// Kept in view while the grid scrolls sideways.
const sticky: CSSProperties = {
  position: "sticky",
  left: 0,
  zIndex: 1,
  background: "var(--color-panel-solid)",
};

/** The direction of what moves, by its icons. */
function Directions({ totals }: { totals: Totals }) {
  return (
    <Flex gap="1" align="center" style={{ color: "var(--gray-11)" }}>
      {directionsOf(totals).map((direction) => (
        <DirectionIcon key={direction} direction={direction} size={14} />
      ))}
    </Flex>
  );
}

/** How much moves, on the scale of `scale`: in blue if it moves one way, and split
 * into consumed (orange) and produced (aqua) if both. */
function AmountBar({ totals, scale }: { totals: Totals; scale: number }) {
  const { consumed, produced } = shares(totals, scale);
  const both = directionsOf(totals).length > 1;
  return (
    <Flex height="6px" width="100%" style={{ borderRadius: 3, overflow: "hidden" }}>
      {both ? (
        <>
          <div style={{ width: `${consumed * 100}%`, background: CONSUMED }} />
          <div style={{ width: `${produced * 100}%`, background: PRODUCED }} />
        </>
      ) : (
        <div style={{ width: `${(consumed + produced) * 100}%`, background: AMOUNT }} />
      )}
      <div style={{ flex: 1, background: "var(--gray-a3)" }} />
    </Flex>
  );
}

// The totals, on a band of their own beyond the edges of the matrix.
const band: CSSProperties = { borderRadius: 6, background: "var(--gray-a2)", padding: "6px 10px" };

/** A line along the edge of the matrix, in a track of the grid of its own, so that
 * the gaps between cells do not break it. */
const Edge = ({ style }: { style: CSSProperties }) => (
  <div aria-hidden style={{ background: "var(--gray-a7)", ...style }} />
);

/** A total: its net with its direction, and a bar on the scale of the largest total
 * beside it. */
function Total({ totals, scale, unit }: { totals: Totals; scale: number; unit: string }) {
  return (
    <Flex direction="column" gap="1" justify="center" title={describe(totals, unit)} style={band}>
      <Flex gap="1" align="center">
        <Directions totals={totals} />
        <Text size="1" color="gray" style={{ fontVariantNumeric: "tabular-nums" }}>
          {formatSigned(totals.consumed + totals.produced)}
        </Text>
      </Flex>
      <AmountBar totals={totals} scale={scale} />
    </Flex>
  );
}

/** A cell, tinted in blue: the more moves, the stronger. One that moves both ways
 * shows how much in each. */
function GridCell({
  cell,
  scale,
  unit,
  label,
  onClick,
}: {
  cell: Totals | undefined;
  scale: number;
  unit: string;
  label: string;
  onClick: () => void;
}) {
  if (!cell) return <div style={{ borderRadius: 6, background: "var(--gray-a2)" }} />;
  const both = directionsOf(cell).length > 1;
  return (
    <button
      type="button"
      aria-label={`${label}: ${describe(cell, unit).replaceAll("\n", ", ")}`}
      title={describe(cell, unit)}
      onClick={onClick}
      className="ocean-cell"
      style={{
        ...plain,
        borderRadius: 6,
        padding: "8px 10px",
        background: amountTint(moved(cell) / scale),
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 6,
      }}
    >
      <Flex gap="1" align="center">
        <Directions totals={cell} />
        <Text size="2" weight="medium" style={{ fontVariantNumeric: "tabular-nums" }}>
          {formatSigned(cell.consumed + cell.produced)}
        </Text>
      </Flex>
      {both && <AmountBar totals={cell} scale={moved(cell)} />}
    </button>
  );
}

function Label({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="ocean-cell"
      style={{ ...plain, borderRadius: 6 }}
    >
      {children}
    </button>
  );
}

// Which activity causes the flow, and where it happens: object types by
// activities, with the totals of each at the end. Dummies and interval events are
// marked, as they are not of the process. Choosing narrows the page to it.
export default function OriginGrid({ matrix, unit, onSelect }: OriginGridProps) {
  const { activities, objectTypes, cells, byActivity, byObjectType, total } = matrix;
  const cellScale = largest(cells.flat().filter((cell) => cell !== undefined));
  const activityScale = largest(byActivity.values());
  const typeScale = largest(byObjectType.values());

  return (
    <div style={{ overflowX: "auto" }}>
      <style>
        {
          ".ocean-cell:hover{filter:brightness(0.96)}.ocean-cell:focus-visible{outline:2px solid var(--accent-8)}"
        }
      </style>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `minmax(120px, max-content) repeat(${activities.length}, minmax(104px, 1fr)) 1px minmax(104px, 0.7fr)`,
          gridTemplateRows: `auto repeat(${objectTypes.length}, minmax(56px, auto)) 1px minmax(48px, auto)`,
          gap: 4,
          alignItems: "stretch",
        }}
      >
        {/* Placed first: the cells flow around them. */}
        <Edge style={{ gridColumn: activities.length + 2, gridRow: "1 / -1" }} />
        <Edge style={{ gridRow: objectTypes.length + 2, gridColumn: "1 / -1" }} />
        <div style={sticky} />
        {activities.map((activity) => (
          <Flex key={activity} align="end" pb="1" minWidth="0">
            <Label onClick={() => onSelect({ activity })}>
              <Flex align="center" gap="1" minWidth="0">
                {matrix.intervals.has(activity) && (
                  <CalendarRangeIcon size={14} aria-label="Interval" style={{ flexShrink: 0 }} />
                )}
                <TypeBadge scope="activity" name={activity} />
              </Flex>
            </Label>
          </Flex>
        ))}
        <Flex align="end" pb="1" px="2">
          <Text size="1" weight="medium" color="gray">
            Total
          </Text>
        </Flex>

        {objectTypes.map((objectType, row) => (
          <div key={objectType} style={{ display: "contents" }}>
            <Flex align="center" pr="2" style={sticky}>
              <Label onClick={() => onSelect({ objectType })}>
                {matrix.dummies.has(objectType) ? (
                  <Badge size="2" color="amber">
                    {objectType}
                  </Badge>
                ) : (
                  <TypeBadge scope="objectType" name={objectType} />
                )}
              </Label>
            </Flex>
            {activities.map((activity, column) => (
              <GridCell
                key={activity}
                cell={cells[row][column]}
                scale={cellScale}
                unit={unit}
                label={`${activity} at ${objectType}`}
                onClick={() => onSelect({ activity, objectType })}
              />
            ))}
            <Total totals={byObjectType.get(objectType) ?? total} scale={typeScale} unit={unit} />
          </div>
        ))}

        <Flex align="center" style={sticky}>
          <Text size="1" weight="medium" color="gray">
            Total
          </Text>
        </Flex>
        {activities.map((activity) => (
          <Total
            key={activity}
            totals={byActivity.get(activity) ?? total}
            scale={activityScale}
            unit={unit}
          />
        ))}
        <Total totals={total} scale={moved(total)} unit={unit} />
      </div>
    </div>
  );
}
