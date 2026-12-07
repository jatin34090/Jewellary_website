import {
  Global,
  Inject,
  Logger,
  Module,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { Redis } from "ioredis";

import { ENV } from "../../config/config.module";
import type { Env } from "../../config/env";
import { REDIS, REDIS_CONNECT_TIMEOUT_MS, REDIS_SHUTDOWN_TIMEOUT_MS } from "./redis.constants";

const logger = new Logger("Redis");

/**
 * Creates the client. Commands fail at once when the connection is down, instead of queueing
 * until it returns. Reconnection backs off, capped at five seconds.
 */
export function createRedisClient(url: string): Redis {
  const client = new Redis(url, {
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
    retryStrategy: (attempt: number) => Math.min(attempt * 250, 5_000),
  });
  // Errors are handled here so an outage never reaches Node as an unhandled event.
  // Only the error code is logged: the message can include connection details.
  client.on("ready", () => {
    logger.log("Connected");
  });
  client.on("error", (error: NodeJS.ErrnoException) => {
    logger.warn(`Connection problem: ${error.code ?? "unknown"}`);
  });
  return client;
}

/** Shared Redis client. Optional: when REDIS_URL is unset, the REDIS provider is null. */
@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      inject: [ENV],
      useFactory: (env: Env): Redis | null =>
        env.redisUrl === null ? null : createRedisClient(env.redisUrl),
    },
  ],
  exports: [REDIS],
})
export class RedisModule implements OnModuleInit, OnModuleDestroy {
  constructor(@Inject(REDIS) private readonly client: Redis | null) {}

  /**
   * Waits at most one connect timeout for the first connection, so the first readiness result is
   * meaningful. A failure or timeout never stops startup: the client keeps retrying in the background.
   */
  async onModuleInit(): Promise<void> {
    if (!this.client) return;
    try {
      await withDeadline(this.client.connect(), REDIS_CONNECT_TIMEOUT_MS);
    } catch (error: unknown) {
      logger.warn(`Not connected at startup (${errorCode(error)}). Retrying in the background.`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.client) return;
    await closeClient(this.client);
  }
}

/** Sends QUIT, waits briefly, then drops the connection whatever happened. */
async function closeClient(client: Redis): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, REDIS_SHUTDOWN_TIMEOUT_MS);
    timer.unref();
  });
  try {
    await Promise.race([client.quit().then(() => undefined), timeout]);
  } catch {
    // QUIT fails when the connection is already gone. Nothing else to do.
  } finally {
    if (timer) clearTimeout(timer);
    client.disconnect();
  }
}

async function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error("timeout"));
    }, ms);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function errorCode(error: unknown): string {
  return error instanceof Error && "code" in error && typeof error.code === "string"
    ? error.code
    : "unknown";
}
