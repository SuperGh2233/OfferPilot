import { isRecord } from "../validation";

/** Error carrying the HTTP status and the user-facing message chosen for it. */
export class HttpRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "HttpRequestError";
  }
}

/**
 * Fetches a JSON endpoint and returns the parsed body.
 *
 * Non-JSON bodies (gateway HTML error pages, empty 502/504 responses) never
 * surface as parser errors: failed responses use the server `error` string when
 * present, otherwise `fallbackMessage`.
 */
export async function fetchJson(path: string, init: RequestInit | undefined, fallbackMessage: string): Promise<unknown> {
  const response = await fetch(path, init);
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    if (response.ok) throw new HttpRequestError(fallbackMessage, response.status);
  }
  if (!response.ok) {
    const message = isRecord(payload) && typeof payload.error === "string" ? payload.error : fallbackMessage;
    throw new HttpRequestError(message, response.status);
  }
  return payload;
}
