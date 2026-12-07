import { afterEach, describe, expect, it, vi } from "vitest";

// The real module imports "server-only", which throws outside a server render. Tests stand in for it.
vi.mock("server-only", () => ({}));

const KEY = "storefront-service-key-of-at-least-32-chars";

interface Sent {
  url: string;
  headers: Record<string, string>;
}

/** Replaces fetch with a recorder that answers every call with an empty successful envelope. */
function recordRequests(): Sent[] {
  const sent: Sent[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: { headers?: Record<string, string> }) => {
      sent.push({ url, headers: { ...(init?.headers ?? {}) } });
      return Promise.resolve(
        new Response(JSON.stringify({ success: true, data: [] }), { status: 200 }),
      );
    }),
  );
  return sent;
}

/** Loads a fresh copy of the module so its environment is read again. */
async function loadClient() {
  vi.resetModules();
  return import("./client");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("server API client: service identity", () => {
  it("sends the key only to the internal URL when both are configured", async () => {
    vi.stubEnv("API_INTERNAL_URL", "http://127.0.0.1:3001/api/v1");
    vi.stubEnv("INTERNAL_SERVICE_KEY", KEY);
    const sent = recordRequests();

    const { apiGet } = await loadClient();
    await apiGet("/categories");

    expect(sent[0]?.url).toBe("http://127.0.0.1:3001/api/v1/categories");
    expect(sent[0]?.headers["x-internal-service-key"]).toBe(KEY);
  });

  it("never sends the key when the internal URL is missing, so it stays off public paths", async () => {
    vi.stubEnv("API_INTERNAL_URL", "");
    vi.stubEnv("INTERNAL_SERVICE_KEY", KEY);
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.example.com/api/v1");
    const sent = recordRequests();

    const { apiGet } = await loadClient();
    await apiGet("/categories");

    expect(sent[0]?.url).toBe("https://api.example.com/api/v1/categories");
    expect(sent[0]?.headers).not.toHaveProperty("x-internal-service-key");
  });

  it("sends no key when none is configured", async () => {
    vi.stubEnv("API_INTERNAL_URL", "http://127.0.0.1:3001/api/v1");
    vi.stubEnv("INTERNAL_SERVICE_KEY", "");
    const sent = recordRequests();

    const { apiGet } = await loadClient();
    await apiGet("/categories");

    expect(sent[0]?.headers).not.toHaveProperty("x-internal-service-key");
  });

  it("does not put the key in error messages", async () => {
    vi.stubEnv("API_INTERNAL_URL", "http://127.0.0.1:3001/api/v1");
    vi.stubEnv("INTERNAL_SERVICE_KEY", KEY);
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("upstream failure", { status: 503 }))),
    );

    const { apiGet } = await loadClient();
    let message = "";
    try {
      await apiGet("/categories");
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).not.toContain(KEY);
  });
});
