import { Controller, Get, Inject, ServiceUnavailableException } from "@nestjs/common";
import { ApiOperation, ApiServiceUnavailableResponse, ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import { HealthCheck, HealthCheckService, type HealthCheckResult } from "@nestjs/terminus";
import type { AppPrismaClient } from "@jewellery/database";

import { Public } from "../../common/auth/auth.decorators";
import { PRISMA } from "../../prisma/prisma.module";
import { REDIS } from "../redis/redis.constants";
import { RedisHealthIndicator } from "../redis/redis.health";
import type { Redis } from "ioredis";
import { DatabaseHealthIndicator } from "./database.health";

@ApiTags("Health")
@SkipThrottle({ default: true })
@Controller("health")
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly database: DatabaseHealthIndicator,
    private readonly redisHealth: RedisHealthIndicator,
    @Inject(PRISMA) private readonly prisma: AppPrismaClient,
    @Inject(REDIS) private readonly redis: Redis | null,
  ) {}

  /** Liveness: the process is up. Does not touch dependencies, so a database blip cannot restart the container. */
  @Public()
  @Get("live")
  @ApiOperation({ summary: "Liveness probe" })
  live(): { status: "ok" } {
    return { status: "ok" };
  }

  /**
   * Readiness: the process can serve traffic. Checks the database, and Redis when it is configured.
   * Redis is reported as unhealthy only when configured and not answering.
   */
  @Public()
  @Get()
  @HealthCheck()
  @ApiOperation({ summary: "Readiness probe, including database and Redis connectivity" })
  @ApiServiceUnavailableResponse({ description: "A dependency is unavailable" })
  async check(): Promise<HealthCheckResult> {
    try {
      return await this.health.check([
        () => this.database.check(this.prisma),
        () => this.redisHealth.check(this.redis),
      ]);
    } catch (error: unknown) {
      if (error instanceof ServiceUnavailableException) {
        // Terminus puts the per-dependency result in the exception. Return it in the same `data`
        // shape as a healthy response, so the body names the failing dependency. The indicators only
        // ever contribute fixed messages and statuses, never connection strings or raw errors.
        throw new ServiceUnavailableException({
          message: "One or more dependencies are unavailable",
          data: error.getResponse(),
        });
      }
      throw error;
    }
  }
}
