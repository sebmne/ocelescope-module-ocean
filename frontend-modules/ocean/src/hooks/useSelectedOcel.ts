import { useGetOcel } from "@ocelescope/api-base";
import { useCurrentOcel } from "@ocelescope/core";

/** The log selected in the app. `log` is undefined until its metadata is there. */
export function useSelectedOcel() {
  const { id } = useCurrentOcel();
  const metadata = useGetOcel(id ?? "", { query: { enabled: id !== null } });
  const log = metadata.data && {
    id: metadata.data.id,
    name: metadata.data.name,
    isSocel: metadata.data.extensions.some((extension) => extension.name === "socel"),
  };
  return { log, metadata };
}
