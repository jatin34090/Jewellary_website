import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("browser API client", () => {
  it("sends only public headers, never the service key", async () => {
    const sent: { headers: Record<string, string> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: { headers?: Record<string, string> }) => {
        sent.push({ headers: { ...(init?.headers ?? {}) } });
        return Promise.resolve(
          new Response(JSON.stringify({ success: true, data: [] }), { status: 200 }),
        );
      }),
    );

    const { browserGet, browserPost } = await import("./browser-client");
    await browserGet("/categories");
    await browserPost("/auth/login", { email: "a@example.com", password: "x" });

    expect(sent[0]?.headers).toEqual({ Accept: "application/json" });
    expect(sent[1]?.headers).toEqual({
      Accept: "application/json",
      "Content-Type": "application/json",
    });
    for (const request of sent) {
      expect(Object.keys(request.headers).map((name) => name.toLowerCase())).not.toContain(
        "x-internal-service-key",
      );
    }
  });

  it("does not reference the service key or the internal URL at all", () => {
    const source = readFileSync(
      fileURLToPath(new URL("./browser-client.ts", import.meta.url)),
      "utf8",
    );
    expect(source).not.toContain("INTERNAL_SERVICE_KEY");
    expect(source).not.toContain("API_INTERNAL_URL");
    expect(source).not.toContain("x-internal-service-key");
  });
});
