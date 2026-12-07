import { describe, expect, it } from "vitest";

import { loadEnv } from "./env";

const VALID = {
  DATABASE_URL: "postgresql://user:pass@127.0.0.1:5433/db",
  JWT_ACCESS_SECRET: "x".repeat(40),
};

describe("loadEnv", () => {
  it("applies safe defaults for local development", () => {
    const env = loadEnv({ ...VALID, NODE_ENV: "development" });

    expect(env.host).toBe("127.0.0.1");
    expect(env.port).toBe(3001);
    expect(env.cookieSecure).toBe(false);
    expect(env.swaggerEnabled).toBe(true);
    expect(env.accessTokenTtlSeconds).toBe(900);
    expect(env.corsOrigins).toEqual(["http://localhost:3000"]);
  });

  it("secures cookies and disables Swagger by default in production", () => {
    const env = loadEnv({ ...VALID, NODE_ENV: "production", TRUST_PROXY_HOPS: "1" });

    expect(env.cookieSecure).toBe(true);
    expect(env.swaggerEnabled).toBe(false);
  });

  it("rejects a short JWT secret", () => {
    expect(() => loadEnv({ ...VALID, JWT_ACCESS_SECRET: "too-short" })).toThrow(
      /JWT_ACCESS_SECRET must be at least 32 characters/,
    );
  });

  it("reports every missing or invalid value in one error", () => {
    let message = "";
    try {
      loadEnv({ API_PORT: "not-a-number", NODE_ENV: "staging" });
    } catch (error) {
      message = error instanceof Error ? error.message : "";
    }

    expect(message).toContain("DATABASE_URL is required");
    expect(message).toContain("JWT_ACCESS_SECRET is required");
    expect(message).toContain("API_PORT must be");
    expect(message).toContain("NODE_ENV must be");
  });

  it("leaves Redis disabled when REDIS_URL is unset or empty", () => {
    expect(loadEnv({ ...VALID }).redisUrl).toBeNull();
    expect(loadEnv({ ...VALID, REDIS_URL: "   " }).redisUrl).toBeNull();
  });

  it("accepts a redis:// or rediss:// URL", () => {
    const url = "redis://:example-pass@127.0.0.1:6381/0";
    expect(loadEnv({ ...VALID, REDIS_URL: url }).redisUrl).toBe(url);
    expect(loadEnv({ ...VALID, REDIS_URL: "rediss://h.example.com:6380" }).redisUrl).toBe(
      "rediss://h.example.com:6380",
    );
  });

  it("rejects a Redis URL with the wrong scheme or no host, without echoing it", () => {
    const secret = "super-secret-value";
    for (const bad of [`http://:${secret}@127.0.0.1:6381`, `redis://:${secret}@`, "not a url"]) {
      let message = "";
      try {
        loadEnv({ ...VALID, REDIS_URL: bad });
      } catch (error) {
        message = error instanceof Error ? error.message : "";
      }
      expect(message).toContain("REDIS_URL must be a redis:// or rediss:// URL");
      expect(message).not.toContain(secret);
    }
  });

  it("requires TRUST_PROXY_HOPS in production, with no silent default", () => {
    expect(() => loadEnv({ ...VALID, NODE_ENV: "production" })).toThrow(
      /TRUST_PROXY_HOPS is required in production/,
    );
  });

  it("accepts an explicit 0 in production and defaults to 0 in development", () => {
    expect(loadEnv({ ...VALID, NODE_ENV: "production", TRUST_PROXY_HOPS: "0" }).trustProxy).toBe(0);
    expect(loadEnv({ ...VALID, NODE_ENV: "development" }).trustProxy).toBe(0);
  });

  it("rejects invalid proxy hop counts in production", () => {
    for (const bad of ["abc", "6", "-1", "1.5"]) {
      expect(() => loadEnv({ ...VALID, NODE_ENV: "production", TRUST_PROXY_HOPS: bad })).toThrow(
        /TRUST_PROXY_HOPS must be an integer between 0 and 5/,
      );
    }
  });

  it("leaves service identity disabled when INTERNAL_SERVICE_KEY is unset", () => {
    expect(loadEnv({ ...VALID }).internalServiceKey).toBeNull();
  });

  it("accepts a key of at least 32 characters that differs from the JWT secret", () => {
    const key = "s".repeat(40);
    expect(loadEnv({ ...VALID, INTERNAL_SERVICE_KEY: key }).internalServiceKey).toBe(key);
  });

  it("rejects a short service key, or one equal to the JWT secret, without echoing it", () => {
    let message = "";
    try {
      loadEnv({ ...VALID, INTERNAL_SERVICE_KEY: "short-service-key-value" });
    } catch (error) {
      message = error instanceof Error ? error.message : "";
    }
    expect(message).toContain("INTERNAL_SERVICE_KEY must be at least 32 characters");
    expect(message).not.toContain("short-service-key-value");

    expect(() => loadEnv({ ...VALID, INTERNAL_SERVICE_KEY: VALID.JWT_ACCESS_SECRET })).toThrow(
      /must differ from JWT_ACCESS_SECRET/,
    );
  });

  it("defaults the service ceiling to 600 per minute and rejects invalid values", () => {
    expect(loadEnv({ ...VALID }).serviceRateLimitPerMinute).toBe(600);
    expect(() => loadEnv({ ...VALID, SERVICE_RATE_LIMIT_PER_MINUTE: "0" })).toThrow(
      /SERVICE_RATE_LIMIT_PER_MINUTE must be an integer/,
    );
  });

  it("parses a comma-separated list of CORS origins", () => {
    const env = loadEnv({
      ...VALID,
      CORS_ORIGINS: " https://shop.example.com , http://localhost:3000 ,",
    });

    expect(env.corsOrigins).toEqual(["https://shop.example.com", "http://localhost:3000"]);
  });
});
