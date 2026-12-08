import { useGetOcel } from "@ocelescope/api-base";
import {
  type GetQuantityTimeBy,
  getGetFlowTotalsQueryKey,
  getGetQuantityCellsQueryKey,
  getGetQuantityRowsQueryKey,
  getGetQuantityTimeQueryKey,
  type TimeUnit,
  useGetFlowTotals,
  useGetQuantityCells,
  useGetQuantityRows,
  useGetQuantityTime,
} from "../../../api/ocean";
import { type Scope, scopeParams } from "../model/scope";

export const PAGE_SIZE = 50;

/** When the log's details were last loaded. Ocelescope loads them again when its
 * filters change, so the quantities are asked for again with them. */
function useLogVersion(ocelId: string) {
  return useGetOcel(ocelId).dataUpdatedAt;
}

export function useFlowTotals(ocelId: string) {
  const version = useLogVersion(ocelId);
  return useGetFlowTotals(ocelId, undefined, {
    query: { queryKey: [...getGetFlowTotalsQueryKey(ocelId), version] },
  });
}

export function useCells(ocelId: string, flow: string, scope: Scope) {
  const version = useLogVersion(ocelId);
  const params = { flow, ...scopeParams(scope) };
  return useGetQuantityCells(ocelId, params, {
    query: { queryKey: [...getGetQuantityCellsQueryKey(ocelId, params), version] },
  });
}

export function useTime(
  ocelId: string,
  flow: string,
  scope: Scope,
  by: Exclude<GetQuantityTimeBy, "object">,
  unit: TimeUnit | null,
) {
  const version = useLogVersion(ocelId);
  const params = { flow, ...scopeParams(scope), by, ...(unit && { unit }) };
  return useGetQuantityTime(ocelId, params, {
    query: {
      queryKey: [...getGetQuantityTimeQueryKey(ocelId, params), version],
      placeholderData: (previous) => previous,
    },
  });
}

export function useRows(ocelId: string, flow: string, scope: Scope, page: number) {
  const version = useLogVersion(ocelId);
  const params = { flow, ...scopeParams(scope), page, pageSize: PAGE_SIZE };
  return useGetQuantityRows(ocelId, params, {
    query: {
      queryKey: [...getGetQuantityRowsQueryKey(ocelId, params), version],
      placeholderData: (previous) => previous,
    },
  });
}
