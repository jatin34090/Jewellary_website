import { Controller, Get, Inject, Module } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Prisma, type AppPrismaClient } from "@jewellery/database";

import { Roles } from "../../common/auth/auth.decorators";
import { CATALOGUE_ROLES } from "../../common/auth/roles.constants";
import { moneyString } from "../../common/money";
import { PRISMA } from "../../prisma/prisma.module";
import { presentOrder } from "../orders/order.presenter";
import { MAX_BOOKING_ATTEMPTS } from "../shipping/shipments.service";

const REVENUE_STATUSES = ["PAID", "PROCESSING", "SHIPPED", "DELIVERED"] as const;

/** One colour that is running low. The name is the product name, with the colour when it has more than one. */
export interface LowStockRow {
  productId: string;
  variantId: string;
  name: string;
  variantName: string | null;
  sku: string;
  sellable: number;
  threshold: number;
}

export interface DashboardView {
  products: Record<string, number>;
  last30Days: { orders: number; revenue: string };
  pendingPayments: number;
  lowStock: LowStockRow[];
  /** Paid orders whose courier booking has used every retry. These need a manual booking. */
  shipmentsNeedingAttention: {
    orderNumber: string;
    bookingAttempts: number;
    lastError: string | null;
  }[];
  recentOrders: ReturnType<typeof presentOrder>[];
}

@ApiTags("Admin: Dashboard")
@ApiBearerAuth()
@Roles(...CATALOGUE_ROLES)
@Controller("admin/dashboard")
export class DashboardController {
  constructor(@Inject(PRISMA) private readonly prisma: AppPrismaClient) {}

  @Get()
  @ApiOperation({
    summary: "Store overview: product counts, 30-day sales, low stock and recent orders",
  })
  async overview(): Promise<DashboardView> {
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const revenueWhere: Prisma.OrderWhereInput = {
      status: { in: [...REVENUE_STATUSES] },
      paidAt: { gte: since },
    };

    const [statusGroups, orderCount, revenue, pendingPayments, lowStock, recent, exhausted] =
      await Promise.all([
        this.prisma.product.groupBy({
          by: ["status"],
          where: { deletedAt: null },
          _count: { _all: true },
        }),
        this.prisma.order.count({ where: revenueWhere }),
        this.prisma.order.aggregate({ where: revenueWhere, _sum: { totalAmount: true } }),
        this.prisma.order.count({ where: { status: "PENDING_PAYMENT" } }),
        this.prisma.$queryRaw<LowStockRow[]>`
        SELECT p.id AS "productId", v.id AS "variantId", p.name,
               CASE WHEN v."isDefault" THEN NULL ELSE v.name END AS "variantName", v.sku,
               (i."quantityOnHand" - i."quantityReserved")::int AS sellable,
               i."lowStockThreshold"::int AS threshold
        FROM "Inventory" i
        JOIN "ProductVariant" v ON v.id = i."variantId"
        JOIN "Product" p ON p.id = v."productId"
        WHERE p."deletedAt" IS NULL
          AND p.status = 'ACTIVE'
          AND v."deletedAt" IS NULL
          AND v."isActive" = true
          AND (i."quantityOnHand" - i."quantityReserved") <= i."lowStockThreshold"
        ORDER BY sellable ASC
        LIMIT 10`,
        this.prisma.order.findMany({
          orderBy: { createdAt: "desc" },
          take: 5,
          include: { items: true, shipments: true },
        }),
        this.prisma.shipment.findMany({
          where: {
            awbCode: null,
            bookingAttempts: { gte: MAX_BOOKING_ATTEMPTS },
            order: { status: "PAID" },
          },
          orderBy: { updatedAt: "desc" },
          take: 10,
          select: {
            bookingAttempts: true,
            lastError: true,
            order: { select: { orderNumber: true } },
          },
        }),
      ]);

    return {
      products: Object.fromEntries(statusGroups.map((group) => [group.status, group._count._all])),
      last30Days: {
        orders: orderCount,
        revenue: moneyString(revenue._sum.totalAmount ?? 0),
      },
      pendingPayments,
      lowStock,
      shipmentsNeedingAttention: exhausted.map((shipment) => ({
        orderNumber: shipment.order.orderNumber,
        bookingAttempts: shipment.bookingAttempts,
        lastError: shipment.lastError,
      })),
      recentOrders: recent.map(presentOrder),
    };
  }
}

@Module({
  controllers: [DashboardController],
})
export class DashboardModule {}
