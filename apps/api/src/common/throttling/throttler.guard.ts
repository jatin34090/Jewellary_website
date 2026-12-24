import { Inject, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import {
  ThrottlerGuard,
  ThrottlerStorage,
  type ThrottlerModuleOptions,
  type ThrottlerRequest,
} from "@nestjs/throttler";

import { ENV } from "../../config/config.module";
import type { Env } from "../../config/env";

/** The token @nestjs/throttler registers its module options under. It is not exported, so it is repeated here. */
const THROTTLER_OPTIONS = "THROTTLER:MODULE_OPTIONS";

/**
 * The app's throttler guard. In development, DEV_RATE_LIMIT_MULTIPLIER raises every limit (the per-route
 * limits from @Throttle included) so testing does not trip them. Production always uses the real limits;
 * config refuses a multiplier above 1 there.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  constructor(
    @Inject(THROTTLER_OPTIONS) options: ThrottlerModuleOptions,
    @Inject(ThrottlerStorage) storageService: ThrottlerStorage,
    reflector: Reflector,
    @Inject(ENV) private readonly env: Env,
  ) {
    super(options, storageService, reflector);
  }

  protected override handleRequest(requestProps: ThrottlerRequest): Promise<boolean> {
    const multiplier = this.env.devRateLimitMultiplier;
    if (multiplier === 1) return super.handleRequest(requestProps);
    return super.handleRequest({ ...requestProps, limit: requestProps.limit * multiplier });
  }
}
