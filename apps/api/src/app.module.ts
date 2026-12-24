import { Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { JwtModule } from "@nestjs/jwt";
import { AppThrottlerGuard } from "./common/throttling/throttler.guard";
import { ThrottlerModule, type ThrottlerModuleOptions } from "@nestjs/throttler";
import type { Request } from "express";

import { ConfigModule, ENV } from "./config/config.module";
import type { Env } from "./config/env";
import {
  isServiceRequest,
  requestTracker,
  serviceTracker,
} from "./common/identity/client-identity";
import { JwtAuthGuard } from "./common/auth/jwt-auth.guard";
import { RolesGuard } from "./common/auth/roles.guard";
import { HttpExceptionFilter } from "./common/filters/http-exception.filter";
import { ResponseInterceptor } from "./common/response/response.interceptor";
import { AuditModule } from "./modules/audit/audit.module";
import { AuthModule } from "./modules/auth/auth.module";
import { AddressesModule } from "./modules/addresses/addresses.module";
import { AnalyticsModule } from "./modules/analytics/analytics.module";
import { BannersModule } from "./modules/banners/banners.module";
import { CustomersModule } from "./modules/customers/customers.module";
import { CategoriesModule } from "./modules/categories/categories.module";
import { CheckoutModule } from "./modules/checkout/checkout.module";
import { CouponsModule } from "./modules/coupons/coupons.module";
import { DashboardModule } from "./modules/dashboard/dashboard.controller";
import { HealthModule } from "./modules/health/health.module";
import { OrdersModule } from "./modules/orders/orders.module";
import { ProductsModule } from "./modules/products/products.module";
import { RedisModule } from "./modules/redis/redis.module";
import { RefundsModule } from "./modules/refunds/refunds.module";
import { ReviewsModule } from "./modules/reviews/reviews.module";
import { SavedItemsModule } from "./modules/saved-items/saved-items.module";
import { SettingsModule } from "./modules/settings/settings.module";
import { UploadsModule } from "./modules/uploads/uploads.controller";
import { UsersModule } from "./modules/users/users.module";
import { PrismaModule } from "./prisma/prisma.module";

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    // Two counters. "default" is per route and per client: public clients keep 120 per minute, and
    // routes with @Throttle() keep their stricter limits. Service traffic (the storefront server) is
    // counted per route too, and also against "service", one aggregate ceiling across all routes.
    // Counters are in memory for now; they move to Redis in Phase 7.3 so limits hold across instances.
    ThrottlerModule.forRootAsync({
      inject: [ENV],
      useFactory: (env: Env): ThrottlerModuleOptions => ({
        throttlers: [
          {
            name: "default",
            ttl: 60_000,
            limit: 120,
            getTracker: (req) =>
              Promise.resolve(requestTracker(req as Request, env.internalServiceKey)),
          },
          {
            name: "service",
            ttl: 60_000,
            limit: env.serviceRateLimitPerMinute,
            // Only service requests are counted here. Public clients never touch this counter.
            skipIf: (context) =>
              !isServiceRequest(
                context.switchToHttp().getRequest<Request>(),
                env.internalServiceKey,
              ),
            // One constant tracker and one key that omits the route: a single aggregate counter.
            getTracker: () => Promise.resolve(serviceTracker()),
            generateKey: (_context, suffix, name) => `${name}:aggregate:${suffix}`,
          },
        ],
      }),
    }),
    JwtModule.register({}),
    HealthModule,
    AuditModule,
    AuthModule,
    UsersModule,
    CategoriesModule,
    ProductsModule,
    AddressesModule,
    CouponsModule,
    SettingsModule,
    CheckoutModule,
    OrdersModule,
    UploadsModule,
    DashboardModule,
    BannersModule,
    CustomersModule,
    SavedItemsModule,
    ReviewsModule,
    RefundsModule,
    AnalyticsModule,
    RedisModule,
  ],
  providers: [
    // Guards run in this order: rate limit, then authentication, then authorisation.
    { provide: APP_GUARD, useClass: AppThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
  ],
})
export class AppModule {}
