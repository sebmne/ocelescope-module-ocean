import { getGetOcelsQueryKey } from "@ocelescope/api-base";
import { useCurrentOcel } from "@ocelescope/core";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useDeriveSocel, useEditSocel } from "../../../api/ocean";
import type { Catalog } from "../model/choices";
import type { Draft } from "../model/draft";
import { toAddition, toClassChanges, toEdits } from "../model/requests";
import { CHECK_KEY } from "./useCheck";

/** Saves a draft: an OCEL's as a new sOCEL, which is then selected, and an
 * sOCEL's in the sOCEL itself. It is saving until what was saved can be shown, so
 * that it is not saved twice. */
export function useSave(ocelId: string, draft: Draft, catalog: Catalog, resource: string) {
  const queryClient = useQueryClient();
  const { setCurrentOcel } = useCurrentOcel();
  const derive = useDeriveSocel<Error>();
  const edit = useEditSocel<Error>();
  const [isSaving, setIsSaving] = useState(false);

  const saving = async (work: () => Promise<void>) => {
    setIsSaving(true);
    try {
      await work();
    } finally {
      setIsSaving(false);
    }
  };

  const create = (name: string) =>
    saving(async () => {
      const added = toAddition(draft, catalog, resource);
      const data = { name, classes: toClassChanges(draft), added };
      const created = await derive.mutateAsync({ ocelId, data });
      // The app only keeps a selection it finds among its logs: load the new one first.
      await queryClient.refetchQueries({ queryKey: getGetOcelsQueryKey() });
      setCurrentOcel(created.ocelId);
    });

  const save = () =>
    saving(async () => {
      await edit.mutateAsync({ ocelId, data: toEdits(draft, catalog, resource) });
      // Everything asked of the log so far was asked of the old one. The draft that
      // was saved is not checked again: the log has its changes now.
      await queryClient.invalidateQueries({
        predicate: ({ queryKey }) => queryKey[0] !== CHECK_KEY,
      });
    });

  return { create, save, isSaving, error: derive.error ?? edit.error };
}
