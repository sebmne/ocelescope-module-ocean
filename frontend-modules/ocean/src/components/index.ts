// The module's shared building blocks and its look: the only place that knows
// the component library (Radix Themes, via r4pm). It holds what the pages use
// now: add a component, or a re-export, when a screen needs it.

// The loading and error states of anything asked from the backend, and the colour
// a name has everywhere in Ocelescope.
export { AsyncBoundary, useColorOf } from "@r4pm/components";
export {
  Badge,
  Box,
  Button,
  Callout,
  Card,
  CardSelector,
  Dialog,
  Flex,
  Grid,
  IconButton,
  SegmentedControl,
  Spinner,
  Switch,
  Table,
  Text,
  TextField,
} from "@r4pm/components/ui";
export { default as Choice } from "./Choice";
export { default as DirectionIcon } from "./DirectionIcon";
export { default as Field } from "./Field";
export { default as FilePicker } from "./FilePicker";
export { default as FixedTable } from "./FixedTable";
export { default as Page } from "./Page";
export { default as RemoveButton } from "./RemoveButton";
export { default as Section } from "./Section";
export { default as Sparkline } from "./Sparkline";
export { default as Stepper } from "./Stepper";
export { default as TaxonomyChoice } from "./TaxonomyChoice";
export { default as TypeBadge } from "./TypeBadge";
