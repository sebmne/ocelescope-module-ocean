import type { TaxonomyNode } from "../../../api/ocean";
import { FixedTable, Grid, Section, Table, TaxonomyChoice, TypeBadge } from "../../../components";
import { useConfig } from "../ConfigContext";
import type { Kind } from "../model/draft";

interface ClassTableProps {
  kind: Kind;
  names: readonly string[];
  taxonomy: readonly TaxonomyNode[];
}

function ClassTable({ kind, names, taxonomy }: ClassTableProps) {
  const { draft, dispatch } = useConfig();
  const classes = new Map(Object.entries(draft.classes[kind]));
  return (
    <FixedTable
      columns={[
        { label: "Type", width: 50 },
        { label: "Class", width: 50 },
      ]}
    >
      {names.map((name) => (
        <Table.Row key={name} align="center">
          <Table.RowHeaderCell>
            <TypeBadge scope={kind === "events" ? "activity" : "objectType"} name={name} />
          </Table.RowHeaderCell>
          <Table.Cell>
            <TaxonomyChoice
              label={`Class of ${name}`}
              taxonomy={taxonomy}
              value={classes.get(name) ?? null}
              onChange={(path) => dispatch({ type: "classify", kind, name, path })}
            />
          </Table.Cell>
        </Table.Row>
      ))}
    </FixedTable>
  );
}

// The class of every object type and activity. Those of objects come first: they
// decide which can be origins.
export default function ClassesStep() {
  const { catalog, taxonomies } = useConfig();
  return (
    <Grid columns={{ initial: "1", md: "2" }} gap="4" align="start">
      <Section title="Objects">
        <ClassTable
          kind="objects"
          names={[...catalog.objectCounts.keys()]}
          taxonomy={taxonomies.objects}
        />
      </Section>
      <Section title="Events">
        <ClassTable kind="events" names={catalog.activities} taxonomy={taxonomies.events} />
      </Section>
    </Grid>
  );
}
