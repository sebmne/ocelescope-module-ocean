import type { Direction } from "../../../api/ocean";
import { attributesFor, type Catalog, flowsFor, isNameFree, originOf, originsFor } from "./choices";
import type { AttributeSource, Draft, NewFlow, SourceChoice } from "./draft";

/** A source while it is chosen, one thing after the other. */
export interface SourceForm {
  id?: string;
  activity?: string;
  attribute?: string;
  direction?: Direction;
  isNewFlow: boolean;
  flowId?: string;
  newFlow: NewFlow;
  origin?: string;
}

export const emptyForm: SourceForm = {
  isNewFlow: true,
  newFlow: { name: "", type: "", unit: "" },
};

export const formOf = (source: AttributeSource): SourceForm => ({
  ...emptyForm,
  ...source,
  isNewFlow: false,
});

/** Starts over with another activity, as nothing else has to fit it. */
export const chooseActivity = (form: SourceForm, activity: string | undefined): SourceForm =>
  activity === form.activity ? form : { ...emptyForm, id: form.id, activity };

/** The attribute gives a new flow its name, unless it was given another. */
export function chooseAttribute(form: SourceForm, attribute: string | undefined): SourceForm {
  const { name } = form.newFlow;
  const isOwnName = name !== "" && name !== form.attribute;
  return {
    ...form,
    attribute,
    newFlow: { ...form.newFlow, name: isOwnName ? name : (attribute ?? "") },
  };
}

/** The flow if it is completely chosen. */
function flowOf(form: SourceForm, draft: Draft, activity: string): string | NewFlow | undefined {
  if (!form.isNewFlow) {
    return flowsFor(draft, activity, form.id).find((flow) => flow.id === form.flowId)?.id;
  }
  const { name, type, unit } = form.newFlow;
  return isNameFree(draft, name) && type && unit ? form.newFlow : undefined;
}

export interface FormProgress {
  hasAttribute: boolean;
  hasDirection: boolean;
  hasFlow: boolean;
  /** The source, once everything is chosen and fits. */
  source?: SourceChoice;
}

/** How far the choice is. Each part counts only if those before do. */
export function progressOf(
  form: SourceForm,
  draft: Draft,
  catalog: Catalog,
  resource: string,
): FormProgress {
  const { id, activity, attribute, direction } = form;
  const nothing = { hasAttribute: false, hasDirection: false, hasFlow: false };
  if (activity === undefined || attribute === undefined) return nothing;
  if (!attributesFor(draft, catalog, activity, id).includes(attribute)) return nothing;
  if (direction === undefined) return { ...nothing, hasAttribute: true };
  const flow = flowOf(form, draft, activity);
  if (flow === undefined) return { ...nothing, hasAttribute: true, hasDirection: true };
  const done = { hasAttribute: true, hasDirection: true, hasFlow: true };
  const origin = originOf(originsFor(draft, catalog, resource, activity), form.origin);
  if (origin === undefined) return done;
  // Only what was chosen, not what followed from a single origin: if another becomes
  // possible, it has to be chosen.
  return { ...done, source: { id, activity, attribute, direction, flow, origin: form.origin } };
}
