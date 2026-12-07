import { Injectable } from "@nestjs/common";
import { HealthIndicatorService, type HealthIndicatorResult } from "@nestjs/terminus";
import type { Redis } from "ioredis";

import { REDIS_PING_TIMEOUT_MS } from "./redis.constants";

@Injectable()
export class RedisHealthIndicator {
  constructor(private readonly indicators: HealthIndicatorService) {}

  /**
   * Not configured counts as healthy: Redis is optional. Configured but not answering PING within
   * the timeout counts as unhealthy. The reply never includes the connection string.
   */
  async check(client: Redis | null, key = "redis"): Promise<HealthIndicatorResult> {
    const indicator = this.indicators.check(key);
    if (client === null) {
      return indicator.up({ configured: false });
    }
    try {
      // PING resolves only with PONG, so a resolved promise means the server answered.
      await withTimeout(client.ping(), REDIS_PING_TIMEOUT_MS);
      return indicator.up();
    } catch {
      return indicator.down({ message: "Redis is unreachable" });
    }
  }
}

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error("timed out"));
    }, ms);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
