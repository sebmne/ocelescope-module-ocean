import { useMutation, useQuery } from "@tanstack/react-query";
import { previewCsv, readCsvFlows } from "../../../api/ocean";
import type { CsvFile } from "../model/draft";

let files = 0;

async function read(file: File): Promise<CsvFile> {
  let content: string;
  try {
    content = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    throw new Error("The CSV file must be UTF-8 text.");
  }
  const { columns, rows } = await previewCsv({ content });
  files += 1;
  return { id: `csv-${files}`, fileName: file.name, content, columns, rows };
}

/** Reads a CSV file, with its columns and first rows. */
export const useCsvFile = () => useMutation({ mutationFn: read });

/** The flows that a column of the file names, once there is one. */
export const useCsvFlows = (file: CsvFile | undefined, column: string | undefined) =>
  useQuery({
    queryKey: ["ocean", "csv-flows", file?.id, column],
    queryFn: ({ signal }) =>
      readCsvFlows({ content: file?.content ?? "", column: column ?? "" }, undefined, signal),
    enabled: file !== undefined && column !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
