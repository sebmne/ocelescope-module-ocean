import { Section } from "../../../components";
import { useConfig } from "../ConfigContext";
import FlowTable from "../parts/FlowTable";
import Sources from "../parts/Sources";

// Where quantities come from, and the flows they are of. A source brings its flow
// along, so the flows follow.
export default function FlowsStep() {
  const { draft } = useConfig();
  return (
    <>
      <Sources />
      {draft.flows.length > 0 && (
        <Section title="Flows">
          <FlowTable />
        </Section>
      )}
    </>
  );
}
