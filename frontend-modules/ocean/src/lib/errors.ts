import { isAxiosError } from "axios";

/** What went wrong, in the backend's words where it gave them. */
export function errorMessage(error: unknown): string {
  if (isAxiosError<{ detail?: unknown }>(error) && typeof error.response?.data?.detail === "string")
    return error.response.data.detail;
  return error instanceof Error ? error.message : String(error);
}
