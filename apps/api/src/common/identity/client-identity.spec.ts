import { describe, expect, it } from "vitest";
import type { Request } from "express";

import {
  constantTimeEqual,
  isServiceRequest,
  publicTracker,
  requestTracker,
  serviceTracker,
} from "./client-identity";

const KEY = "k".repeat(40);

function fakeRequest(headers: Record<string, string | string[] | undefined>, ip = "127.0.0.1") {
  return { headers, ip } as unknown as Request;
}

describe("constantTimeEqual", () => {
  it("accepts equal secrets and rejects different ones, including different lengths", () => {
    expect(constantTimeEqual(KEY, KEY)).toBe(true);
    expect(constantTimeEqual(KEY, KEY.slice(1))).toBe(false);
    expect(constantTimeEqual(KEY, `${KEY}x`)).toBe(false);
    expect(constantTimeEqual("", KEY)).toBe(false);
  });
});

describe("isServiceRequest", () => {
  it("grants the service identity only for the exact configured key", () => {
    expect(isServiceRequest(fakeRequest({ "x-internal-service-key": KEY }), KEY)).toBe(true);
  });

  it("never grants it when service identity is not configured", () => {
    expect(isServiceRequest(fakeRequest({ "x-internal-service-key": KEY }), null)).toBe(false);
  });

  it("refuses a missing, empty, wrong, or differently cased key", () => {
    expect(isServiceRequest(fakeRequest({}), KEY)).toBe(false);
    expect(isServiceRequest(fakeRequest({ "x-internal-service-key": "" }), KEY)).toBe(false);
    expect(isServiceRequest(fakeRequest({ "x-internal-service-key": KEY.slice(1) }), KEY)).toBe(
      false,
    );
    expect(
      isServiceRequest(fakeRequest({ "x-internal-service-key": KEY.toUpperCase() }), KEY),
    ).toBe(false);
  });

  it("refuses a repeated header, since it is not a single key", () => {
    expect(isServiceRequest(fakeRequest({ "x-internal-service-key": [KEY, KEY] }), KEY)).toBe(
      false,
    );
  });

  it("treats any Authorization header as a user request, even alongside a valid key", () => {
    const withBearer = fakeRequest(
      { "x-internal-service-key": KEY, authorization: "Bearer anything" },
      "127.0.0.1",
    );
    expect(isServiceRequest(withBearer, KEY)).toBe(false);
  });
});

describe("tracker keys", () => {
  it("keeps public and service counters in separate namespaces", () => {
    expect(publicTracker(fakeRequest({}, "203.0.113.9"))).toBe("ip:203.0.113.9");
    expect(serviceTracker()).toBe("service:storefront");
    expect(requestTracker(fakeRequest({ "x-internal-service-key": KEY }), KEY)).toBe(
      "service:storefront",
    );
    expect(requestTracker(fakeRequest({}, "203.0.113.9"), KEY)).toBe("ip:203.0.113.9");
  });

  it("never uses a forwarding header as the public identity", () => {
    const forged = fakeRequest(
      {
        "x-forwarded-for": "198.51.100.1",
        "x-real-ip": "198.51.100.2",
        forwarded: "for=198.51.100.3",
      },
      "127.0.0.1",
    );
    expect(publicTracker(forged)).toBe("ip:127.0.0.1");
  });
});
