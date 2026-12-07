import { useState } from "react";
import { type Socel, useGetSocel, useGetTaxonomies, useGetUnits } from "../api/ocean";
import { AsyncBoundary, Page } from "../components";
import { ConfigProvider } from "../features/config/ConfigContext";
import ConfigWizard from "../features/config/ConfigWizard";
import { useCatalog } from "../features/config/data/useCatalog";
import { useSelectedOcel } from "../hooks/useSelectedOcel";

const NOTHING: Socel = { classes: { events: {}, objects: {} }, flows: [] };

// One page for both: an sOCEL starts with its classes and flows, an OCEL without any.
export default function ConfigPage() {
  const { log, metadata } = useSelectedOcel();
  const isSocel = log?.isSocel === true;
  const taxonomies = useGetTaxonomies();
  const units = useGetUnits();
  const catalog = useCatalog(log?.id, isSocel);
  const socel = useGetSocel(log?.id ?? "", undefined, { query: { enabled: isSocel } });
  const [saves, setSaves] = useState(0);

  const saved = isSocel ? socel.data : NOTHING;
  // Nothing can be chosen before it is known what there is to choose from.
  if (log && taxonomies.data && units.data && catalog.data && saved) {
    return (
      // A new key starts over from what was saved; a mere refetch keeps the draft.
      <ConfigProvider
        key={`${log.id}:${saves}`}
        log={log}
        taxonomies={taxonomies.data}
        units={units.data}
        catalog={catalog.data}
        saved={saved}
      >
        <ConfigWizard onSaved={() => setSaves((count) => count + 1)} />
      </ConfigProvider>
    );
  }
  const waiting = [
    metadata,
    ...(log ? [taxonomies, units, catalog, ...(isSocel ? [socel] : [])] : []),
  ];
  const status =
    waiting.find(({ error }) => error) ?? waiting.find(({ data }) => !data) ?? metadata;
  return (
    <Page title="Config">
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
