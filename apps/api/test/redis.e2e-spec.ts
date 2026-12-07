import "reflect-metadata";

import { randomUUID } from "node:crypto";

import { Test, type TestingModule } from "@nestjs/testing";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ConfigModule } from "../src/config/config.module";
import { REDIS } from "../src/modules/redis/redis.constants";
import { RedisModule } from "../src/modules/redis/redis.module";
import { API, createTestContext, type ApiBody, type TestContext } from "./support/app";
import { applyTestEnv, assertTestRedisUrl, readTestEnv, testRedisPrefix } from "./support/test-env";

/** Live-Redis tests run only when the test configuration sets REDIS_URL. */
const HAS_TEST_REDIS = (readTestEnv()["REDIS_URL"] ?? "").trim() !== "";

/**
 * Set JEWELLERY_TEST_REDIS_DOWN=1 when the test Redis is stopped on purpose, to check how the API
 * behaves without it. Live-Redis tests are then skipped by design. This is never the default: if
 * Redis is configured and missing without this flag, those tests fail, so a stopped Redis cannot
 * pass silently.
 */
const REDIS_DOWN_BY_DESIGN = process.env["JEWELLERY_TEST_REDIS_DOWN"] === "1";
const RUN_LIVE_REDIS = HAS_TEST_REDIS && !REDIS_DOWN_BY_DESIGN;

/** Fails if a response leaks the password, a connection string or a stack trace. */
function expectNoConnectionDetails(value: unknown): void {
  const text = JSON.stringify(value);
  for (const forbidden of [
    "closed-port-test-pass",
    "redis://",
    "rediss://",
    "stack",
    "ECONNREFUSED",
    "127.0.0.1",
  ]) {
    expect(text).not.toContain(forbidden);
  }
}

const RUN = randomUUID().slice(0, 8);
const PREFIX = testRedisPrefix(RUN);

/** The closed test port: nothing listens here, so the app sees a configured but unreachable Redis. */
const UNAVAILABLE_URL = "redis://:closed-port-test-pass@127.0.0.1:6382/0";

interface HealthBody {
  status?: string;
  info?: Record<string, { status: string; message?: string; configured?: boolean }>;
  error?: Record<string, { status: string; message?: string }>;
}

/** Runs `work` with REDIS_URL temporarily set (or removed when undefined), then restores it. */
async function withRedisUrl<T>(value: string | undefined, work: () => Promise<T>): Promise<T> {
  const previous = process.env["REDIS_URL"];
  if (value === undefined) {
    delete process.env["REDIS_URL"];
  } else {
    process.env["REDIS_URL"] = value;
  }
  try {
    return await work();
  } finally {
    if (previous === undefined) {
      delete process.env["REDIS_URL"];
    } else {
      process.env["REDIS_URL"] = previous;
    }
  }
}

async function redisModule(value: string | undefined): Promise<TestingModule> {
  return withRedisUrl(value, () =>
    Test.createTestingModule({ imports: [ConfigModule, RedisModule] }).compile(),
  );
}

describe("Test Redis guard", () => {
  it("accepts the isolated test Redis and the closed test port, with a password", () => {
    expect(() => {
      assertTestRedisUrl("redis://:some-pass@127.0.0.1:6381/0");
    }).not.toThrow();
    expect(() => {
      assertTestRedisUrl(UNAVAILABLE_URL);
    }).not.toThrow();
  });

  it("accepts an unset or empty value, which means Redis is disabled", () => {
    expect(() => {
      assertTestRedisUrl(undefined);
    }).not.toThrow();
    expect(() => {
      assertTestRedisUrl("");
    }).not.toThrow();
  });

  it("refuses the development Redis, other hosts, other ports and missing passwords", () => {
    const refused = [
      "redis://:pass@127.0.0.1:6380/0",
      "redis://:pass@localhost:6381/0",
      "redis://:pass@10.0.0.5:6381/0",
      "redis://:pass@127.0.0.1:6379/0",
      "redis://127.0.0.1:6381/0",
      "redis://user:pass@127.0.0.1:6381/0",
      "redis://:pass@127.0.0.1:6381/3",
      "rediss://:pass@127.0.0.1:6381/0",
    ];
    for (const url of refused) {
      expect(() => {
        assertTestRedisUrl(url);
      }).toThrow(/not an allowed test Redis endpoint/);
    }
  });

  it("never echoes the password in a refusal", () => {
    let message = "";
    try {
      assertTestRedisUrl("redis://:very-secret-test-value@127.0.0.1:6380/0");
    } catch (error) {
      message = error instanceof Error ? error.message : "";
    }
    expect(message).toContain("not an allowed test Redis endpoint");
    expect(message).not.toContain("very-secret-test-value");
  });

  it("is applied to the effective configuration, even when a caller overrides it", () => {
    expect(() => {
      applyTestEnv({ REDIS_URL: "redis://:pass@127.0.0.1:6380/0" });
    }).toThrow(/not an allowed test Redis endpoint/);
  });

  it("clears a shell REDIS_URL before applying the test configuration", () => {
    const previous = process.env["REDIS_URL"];
    process.env["REDIS_URL"] = "redis://:pass@127.0.0.1:6380/0";
    try {
      applyTestEnv();
      // Either removed (the test file has no REDIS_URL) or replaced by the test endpoint. Never 6380.
      expect(process.env["REDIS_URL"] ?? "").not.toContain("6380");
    } finally {
      applyTestEnv();
      if (previous === undefined) {
        delete process.env["REDIS_URL"];
      } else {
        process.env["REDIS_URL"] = previous;
      }
    }
  });
});

describe.skipIf(!RUN_LIVE_REDIS)("Isolated test Redis", () => {
  let moduleRef: TestingModule;
  let client: Redis;

  beforeAll(async () => {
    // Every test in this block uses the endpoint from the test configuration, after the guard.
    assertTestRedisUrl(process.env["REDIS_URL"]);
    moduleRef = await redisModule(process.env["REDIS_URL"]);
    await moduleRef.init();
    const resolved = moduleRef.get<Redis | null>(REDIS, { strict: false });
    if (!resolved) throw new Error("Expected a Redis client for the test configuration");
    client = resolved;
  });

  afterAll(async () => {
    // Cleanup removes only keys this run wrote. It never flushes the database.
    let cursor = "0";
    do {
      const [next, keys] = await client.scan(cursor, "MATCH", `${PREFIX}*`, "COUNT", 100);
      cursor = next;
      if (keys.length > 0) await client.del(...keys);
    } while (cursor !== "0");
    await moduleRef.close();
  });

  it("answers PING", async () => {
    expect(await client.ping()).toBe("PONG");
  });

  it("writes and reads only under this run's key prefix", async () => {
    const key = `${PREFIX}probe`;
    await client.set(key, "value-1", "EX", 60);
    expect(await client.get(key)).toBe("value-1");
  });

  it("closes the connection on shutdown", async () => {
    const separate = await redisModule(process.env["REDIS_URL"]);
    await separate.init();
    const separateClient = separate.get<Redis>(REDIS, { strict: false });
    expect(await separateClient.ping()).toBe("PONG");
    await separate.close();
    // The socket closes asynchronously, so wait for the 'end' event rather than reading status at once.
    await new Promise<void>((resolve) => {
      if (separateClient.status === "end") {
        resolve();
        return;
      }
      separateClient.once("end", () => {
        resolve();
      });
      setTimeout(resolve, 2_000).unref();
    });
    expect(separateClient.status).toBe("end");
  });
});

describe("Redis is optional", () => {
  it("provides no client when REDIS_URL is unset", async () => {
    const moduleRef = await redisModule(undefined);
    await moduleRef.init();
    expect(moduleRef.get(REDIS, { strict: false })).toBeNull();
    await moduleRef.close();
  });

  it("fails commands quickly when the configured Redis is unreachable", async () => {
    const moduleRef = await redisModule(UNAVAILABLE_URL);
    await moduleRef.init();
    const client = moduleRef.get<Redis>(REDIS, { strict: false });
    const started = Date.now();
    await expect(client.ping()).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(3_000);
    await moduleRef.close();
  });
});

describe("Health with Redis", () => {
  let ctx: TestContext | undefined;

  afterAll(async () => {
    await ctx?.app.close();
    await ctx?.prisma.$disconnect();
  });

  it.skipIf(!RUN_LIVE_REDIS)(
    "reports Redis as up in readiness when it is configured and reachable",
    async () => {
      ctx = await createTestContext();
      const res = await ctx.http.get(`${API}/health`).expect(200);
      const body = (res.body as ApiBody<HealthBody>).data;
      expect(body.info?.["redis"]?.status).toBe("up");
      expectNoConnectionDetails(res.body);
    },
  );

  it("starts without Redis and reports it as not configured, not failed", async () => {
    const noRedis = await createTestContext({ env: { REDIS_URL: "" } });
    try {
      const res = await noRedis.http.get(`${API}/health`).expect(200);
      const body = (res.body as ApiBody<HealthBody>).data;
      expect(body.info?.["redis"]).toMatchObject({ status: "up", configured: false });
      expectNoConnectionDetails(res.body);
    } finally {
      await noRedis.app.close();
      await noRedis.prisma.$disconnect();
    }
  });

  it("starts with an unreachable Redis: readiness returns 503 and names Redis, database stays up", async () => {
    const down = await createTestContext({ env: { REDIS_URL: UNAVAILABLE_URL } });
    try {
      const started = Date.now();
      const ready = await down.http.get(`${API}/health`).expect(503);
      expect(Date.now() - started).toBeLessThan(5_000);

      const body = ready.body as {
        success: boolean;
        error: { code: string; message: string };
        data: HealthBody;
      };
      expect(body.success).toBe(false);
      expect(body.error.message).toBe("One or more dependencies are unavailable");
      // Redis is the failing dependency; the database indicator is healthy.
      expect(body.data.error?.["redis"]).toMatchObject({ status: "down" });
      expect(body.data.info?.["database"]?.status).toBe("up");
      expect(body.data.info?.["redis"]).toBeUndefined();
      expectNoConnectionDetails(ready.body);

      await down.http.get(`${API}/health/live`).expect(200);
    } finally {
      await down.app.close();
      await down.prisma.$disconnect();
    }
  });
});
