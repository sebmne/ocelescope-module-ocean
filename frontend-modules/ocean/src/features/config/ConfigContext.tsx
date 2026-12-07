import { createContext, type Dispatch, type ReactNode, use, useReducer } from "react";
import type { Socel, Taxonomies, Unit } from "../../api/ocean";
import { useCheck } from "./data/useCheck";
import type { Catalog } from "./model/choices";
import { type Draft, type DraftAction, draftReducer, startDraft } from "./model/draft";
import type { CheckState } from "./model/status";

export interface ConfigLog {
  id: string;
  name: string;
  isSocel: boolean;
}

interface Config {
  log: ConfigLog;
  taxonomies: Taxonomies;
  units: readonly Unit[];
  catalog: Catalog;
  draft: Draft;
  dispatch: Dispatch<DraftAction>;
  check: CheckState;
}

const ConfigContext = createContext<Config | null>(null);

/** The draft that all steps share, and what it depends on. */
export function useConfig(): Config {
  const config = use(ConfigContext);
  if (config === null) throw new Error("useConfig needs a ConfigProvider around it.");
  return config;
}

interface ConfigProviderProps {
  log: ConfigLog;
  taxonomies: Taxonomies;
  units: readonly Unit[];
  catalog: Catalog;
  /** What the log has when editing starts. */
  saved: Socel;
  children: ReactNode;
}

export function ConfigProvider({
  log,
  taxonomies,
  units,
  catalog,
  saved,
  children,
}: ConfigProviderProps) {
  const [draft, dispatch] = useReducer(draftReducer, saved, startDraft);
  const { check } = useCheck(log, draft, catalog, taxonomies.resource);
  return (
    <ConfigContext value={{ log, taxonomies, units, catalog, draft, dispatch, check }}>
      {children}
    </ConfigContext>
  );
}
