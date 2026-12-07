import { Select } from "@r4pm/components/ui";
import type { TaxonomyNode } from "../api/ocean";
import { flattenTaxonomy } from "../lib/taxonomy";

interface TaxonomyChoiceProps {
  label: string;
  taxonomy: readonly TaxonomyNode[];
  /** The path of the class, or null for none. */
  value: string | null;
  /** Whether there has to be a class: none can be shown, but not chosen. */
  required?: boolean;
  invalid?: boolean;
  onChange: (value: string | null) => void;
}

// A path has a prefix, so that none can be mistaken for "none".
const NONE = "none";
const PREFIX = "class:";

// Chooses a class of a taxonomy, of any level, with subclasses indented. It is not
// Ocelescope's OptionPicker, which has one level of groups that cannot be chosen, and
// no indentation, and so cannot show a tree. The choice is shown with its whole path.
// A long one is cut off at the start, as its end says the most, and is shown in full
// on hover.
export default function TaxonomyChoice({
  label,
  taxonomy,
  value,
  required = false,
  invalid = false,
  onChange,
}: TaxonomyChoiceProps) {
  const classes = flattenTaxonomy(taxonomy);
  const chosen = classes.find(({ path }) => path === value);
  const none = required ? "" : NONE;
  return (
    <Select.Root
      value={value === null ? none : PREFIX + value}
      onValueChange={(item) => onChange(item === NONE ? null : item.slice(PREFIX.length))}
    >
      <Select.Trigger
        aria-label={label}
        placeholder={label}
        aria-invalid={invalid}
        color={invalid ? "red" : undefined}
        variant={invalid ? "soft" : "surface"}
        title={chosen?.fullLabel}
        style={{ width: "100%" }}
      >
        <span
          style={{
            display: "block",
            overflow: "hidden",
            textOverflow: "ellipsis",
            // Cuts off the start; the text itself still reads from left to right.
            direction: "rtl",
            textAlign: "left",
          }}
        >
          <bdi dir="ltr">{chosen?.fullLabel ?? "None"}</bdi>
        </span>
      </Select.Trigger>
      <Select.Content>
        {!required && <Select.Item value={NONE}>None</Select.Item>}
        {classes.map(({ path, label, depth }) => (
          <Select.Item
            key={path}
            value={PREFIX + path}
            // Not in the text, which is also what typing searches.
            style={{
              paddingLeft: `calc(var(--select-item-indicator-width) + ${depth} * var(--space-4))`,
            }}
          >
            {label}
          </Select.Item>
        ))}
      </Select.Content>
    </Select.Root>
  );
}
