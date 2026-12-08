import { useState } from "react";
import type { Taxonomies, TimeUnit, Unit } from "../../api/ocean";
import { Page, Section, Spinner } from "../../components";
import { unitLabel } from "../../lib/units";
import { useCells, useFlowTotals, useRows, useTime } from "./data/useQuantities";
import { chosenFlow } from "./model/flows";
import { toMatrix } from "./model/matrix";
import { narrow, type Scope, widen } from "./model/scope";
import Balance from "./parts/Balance";
import FlowMap from "./parts/FlowMap";
import OriginGrid from "./parts/OriginGrid";
import QuantityRows from "./parts/QuantityRows";
import ScopeBar from "./parts/ScopeBar";
import TimeView, { type TimeBy, type TimeMode } from "./parts/TimeView";

interface QuantitiesViewProps {
  ocelId: string;
  taxonomies: Taxonomies;
  units: readonly Unit[];
}

// One flow at a time: its balance, where and why it moves, when, and the rows
// behind it. Choosing in a chart narrows everything to what was chosen.
export default function QuantitiesView({ ocelId, taxonomies, units }: QuantitiesViewProps) {
  const [chosen, setChosen] = useState<string>();
  const [scope, setScope] = useState<Scope>({});
  const [mode, setMode] = useState<TimeMode>("period");
  const [by, setBy] = useState<TimeBy>("activity");
  const [timeUnit, setTimeUnit] = useState<TimeUnit | null>(null);
  const [page, setPage] = useState(1);

  const flows = useFlowTotals(ocelId);
  const flowName = chosenFlow(flows.data ?? [], chosen) ?? "";
  const flow = flows.data?.find((totals) => totals.flow.name === flowName)?.flow;
  const enabled = flow !== undefined;
  const cells = useCells(ocelId, flowName, scope);
  const time = useTime(ocelId, flowName, scope, by, timeUnit);
  const rows = useRows(ocelId, flowName, scope, page);
  const unit = flow ? unitLabel(units, flow.unit) : "";
  const matrix = cells.data && toMatrix(cells.data);

  // From the latest scope, so that changes made at once all count.
  const change = (update: (scope: Scope) => Scope) => {
    setScope(update);
    setPage(1);
  };

  return (
    <Page title="Quantities">
      {flows.data ? (
        <FlowMap
          flows={flows.data}
          taxonomy={taxonomies.flows}
          unitOf={(symbol) => unitLabel(units, symbol)}
          chosen={flowName}
          onChoose={(name) => {
            setChosen(name);
            change(() => ({}));
          }}
        />
      ) : (
        <Spinner />
      )}
      {enabled && (
        <>
          <ScopeBar scope={scope} onWiden={(part) => change((current) => widen(current, part))} />
          {matrix && <Balance totals={matrix.total} unit={unit} />}
          <Section title="Activity × origin">
            {matrix ? (
              <OriginGrid
                matrix={matrix}
                unit={unit}
                onSelect={(choice) => change((current) => narrow(current, choice))}
              />
            ) : (
              <Spinner />
            )}
          </Section>
          <Section title="Over time">
            <TimeView
              series={time.data}
              isLoading={time.isFetching}
              unit={unit}
              mode={mode}
              by={by}
              timeUnit={timeUnit}
              order={(by === "activity" ? matrix?.activities : matrix?.objectTypes) ?? []}
              intervals={matrix?.intervals ?? new Set()}
              dummies={matrix?.dummies ?? new Set()}
              onMode={setMode}
              onBy={setBy}
              onTimeUnit={setTimeUnit}
              onPeriod={(period) => change((current) => narrow(current, { period }))}
              onSelect={(choice) => change((current) => narrow(current, choice))}
            />
          </Section>
          <Section title="Quantities">
            {rows.data ? (
              <QuantityRows page={rows.data} pageNumber={page} unit={unit} onPage={setPage} />
            ) : (
              <Spinner />
            )}
          </Section>
        </>
      )}
    </Page>
  );
}
