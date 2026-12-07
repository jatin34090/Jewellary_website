import "server-only";

// Server-side API client. Pages and server components use this. Browser code uses browser-client.ts,
// so the two entry points cannot be mixed up by accident.

import { SERVER_API_BASE_URL } from "./base-url";
import { ApiError } from "./errors";

interface SuccessEnvelope<T> {
  success: true;
  data: T;
}

interface ErrorEnvelope {
  success: false;
  error: { code: string; message: string };
}

export interface FetchOptions {
  /** Seconds to keep a cached response (ISR). Catalogue reads use a short window. */
  revalidate?: number;
}

/** Header the API uses to recognise this server as the storefront service. */
const INTERNAL_KEY_HEADER = "x-internal-service-key";

/**
 * Where a server-side request goes, and the headers it carries. The service key is sent only when
 * both the internal URL and the key are configured, and only to that internal URL. Without the
 * internal URL, the request uses the public address with no key, so the key never travels over a
 * public path. The key is read per request and is never logged or returned.
 */
function serverRequestTarget(): { base: string; headers: Record<string, string> } {
  const internalUrl = process.env["API_INTERNAL_URL"]?.trim();
  const serviceKey = process.env["INTERNAL_SERVICE_KEY"]?.trim();
  if (internalUrl && serviceKey) {
    return { base: internalUrl, headers: { [INTERNAL_KEY_HEADER]: serviceKey } };
  }
  return { base: SERVER_API_BASE_URL, headers: {} };
}

/**
 * GET from the API and unwrap the `{ success, data }` envelope.
 * Throws ApiError for HTTP or envelope errors. Use apiGetOrNull() when a 404 is an expected outcome.
 */
export async function apiGet<T>(path: string, options: FetchOptions = {}): Promise<T> {
  const target = serverRequestTarget();
  const response = await fetch(`${target.base}${path}`, {
    headers: { Accept: "application/json", ...target.headers },
    next: { revalidate: options.revalidate ?? 60 },
  });

  const body = (await response.json().catch(() => null)) as
    SuccessEnvelope<T> | ErrorEnvelope | null;

  if (!response.ok || !body || !body.success) {
    const error = body && !body.success ? body.error : undefined;
    throw new ApiError(response.status, error?.code ?? "ERROR", error?.message ?? "Request failed");
  }
  return body.data;
}

export async function apiGetOrNull<T>(path: string, options: FetchOptions = {}): Promise<T | null> {
  try {
    return await apiGet<T>(path, options);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
