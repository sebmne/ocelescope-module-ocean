import { useGetTaxonomies, useGetUnits } from "../api/ocean";
import { AsyncBoundary, Callout, Page } from "../components";
import QuantitiesView from "../features/quantities/QuantitiesView";
import { useSelectedOcel } from "../hooks/useSelectedOcel";

// What the quantities of an sOCEL add up to, one flow at a time.
export default function QuantitiesPage() {
  const { log, metadata } = useSelectedOcel();
  const taxonomies = useGetTaxonomies();
  const units = useGetUnits();

  if (log && !log.isSocel) {
    return (
      <Page title="Quantities">
        <Callout.Root color="gray">
          <Callout.Text>Not an sOCEL</Callout.Text>
        </Callout.Root>
      </Page>
    );
  }
  if (log && taxonomies.data && units.data) {
    return (
      <QuantitiesView
        key={log.id}
        ocelId={log.id}
        taxonomies={taxonomies.data}
        units={units.data}
      />
    );
  }
  const waiting = [metadata, taxonomies, units];
  const status =
    waiting.find(({ error }) => error) ?? waiting.find(({ data }) => !data) ?? metadata;
  return (
    <Page title="Quantities">
      <AsyncBoundary<unknown>
        status={status}
        loadingLabel="Loading…"
        errorTitle="The log could not be read"
        onRetry={() => void status.refetch()}
      >
        {() => null}
      </AsyncBoundary>
    </Page>
  );
}
