import "reflect-metadata";

import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AnalyticsService } from "../src/modules/analytics/analytics.service";
import { API, createTestContext, type ApiBody, type TestContext } from "./support/app";
import { uniquePhone } from "./support/phone";

const RUN = randomUUID().slice(0, 8);
const PASSWORD = "Correct-horse-1";

interface AnalyticsBody {
  range: { from: string; to: string; days: number };
  totals: { orders: number; revenue: string; averageOrderValue: string; unitsSold: number };
  daily: { date: string; orders: number; revenue: string }[];
  topProducts: { slug: string; unitsSold: number; revenue: string }[];
  statusCounts: Record<string, number>;
}

describe("Admin analytics API", () => {
  let ctx: TestContext;
  let adminToken = "";
  let customerId = "";
  let productId = "";
  const slug = `analytics-piece-${RUN}`;

  beforeAll(async () => {
    ctx = await createTestContext();
    adminToken = await signInAdmin(ctx);

    const customer = await ctx.prisma.user.create({
      data: {
        email: `e2e-analytics-${RUN}@example.com`,
        passwordHash: "not-used",
        firstName: "Analytics",
      },
    });
    customerId = customer.id;

    const product = await ctx.prisma.product.create({
      data: {
        sku: `ANALYTICS-${RUN}`,
        slug,
        name: "Analytics Piece",
        description: "Test product",
        price: "1200.00",
        status: "ACTIVE",
      },
    });
    productId = product.id;

    await ctx.prisma.order.create({
      data: {
        orderNumber: `JWL-E2E-${RUN}`,
        userId: customerId,
        status: "DELIVERED",
        subtotal: "2400.00",
        totalAmount: "2400.00",
        shippingAddress: { fullName: "Test" },
        paidAt: new Date(),
        items: {
          create: [
            {
              productId,
              sku: `ANALYTICS-${RUN}`,
              name: "Analytics Piece",
              unitPrice: "1200.00",
              quantity: 2,
              lineTotal: "2400.00",
            },
          ],
        },
      },
    });
  });

  afterAll(async () => {
    await ctx.prisma.order.deleteMany({ where: { userId: customerId } });
    await ctx.prisma.product.deleteMany({ where: { id: productId } });
    await ctx.prisma.user.deleteMany({ where: { id: customerId } });
    await ctx.prisma.user.deleteMany({
      where: { email: { contains: RUN, endsWith: "@example.com" } },
    });
    await ctx.prisma.$disconnect();
    await ctx.app.close();
  });

  it("rejects customers and anonymous callers", async () => {
    await ctx.http.get(`${API}/admin/analytics`).expect(401);
  });

  it("rejects unsupported ranges", async () => {
    await ctx.http.get(`${API}/admin/analytics?days=5`, adminToken).expect(400);
  });

  it("returns one row per day for the chosen range, including zero days", async () => {
    const res = await ctx.http.get(`${API}/admin/analytics?days=7`, adminToken).expect(200);
    const body = (res.body as ApiBody<AnalyticsBody>).data;
    expect(body.range.days).toBe(7);
    expect(body.daily).toHaveLength(7);
    expect(body.daily.map((row) => row.date)).toEqual(
      [...body.daily.map((row) => row.date)].sort(),
    );
  });

  it("counts paid sales in totals, daily rows and top products", async () => {
    const res = await ctx.http.get(`${API}/admin/analytics?days=7`, adminToken).expect(200);
    const body = (res.body as ApiBody<AnalyticsBody>).data;

    expect(body.totals.orders).toBeGreaterThanOrEqual(1);
    expect(Number(body.totals.revenue)).toBeGreaterThanOrEqual(2400);
    expect(body.totals.unitsSold).toBeGreaterThanOrEqual(2);
    expect(Number(body.totals.averageOrderValue)).toBeGreaterThan(0);

    const today = body.daily[body.daily.length - 1];
    expect(today?.orders).toBeGreaterThanOrEqual(1);

    const top = body.topProducts.find((item) => item.slug === slug);
    expect(top).toMatchObject({ unitsSold: 2, revenue: "2400.00" });
  });

  it("reports order counts by status for the range", async () => {
    const res = await ctx.http.get(`${API}/admin/analytics?days=7`, adminToken).expect(200);
    const body = (res.body as ApiBody<AnalyticsBody>).data;
    expect(body.statusCounts["DELIVERED"]).toBeGreaterThanOrEqual(1);
  });
});

/**
 * Payments are stored in UTC, but a sale belongs to the India calendar day it was paid on. Times
 * from 18:30 UTC onward are already the next day in India, which is where grouping went wrong.
 *
 * The clock is fixed (`now` is passed in) and the window is in 2000, so this result does not depend
 * on the machine's time and no other suite's orders can fall inside it.
 */
describe("Analytics day boundaries (UTC storage, India calendar days)", () => {
  const RANGE_NOW = new Date("2000-06-10T00:30:00+05:30");
  const EMAIL = `e2e-${RUN}-tz@example.com`;
  let ctx: TestContext;
  let customerId = "";

  // Each order: when it was paid (UTC), its total, and a label for failure messages.
  const SALES = [
    {
      label: "before window, 23:59:59.999 IST on 9 June",
      paidAt: "2000-06-08T18:29:59.999Z",
      total: "50.00",
      inWindow: false,
    },
    {
      label: "9 June 23:50 IST",
      paidAt: "2000-06-09T18:20:00.000Z",
      total: "100.00",
      inWindow: true,
    },
    {
      label: "10 June 00:10 IST",
      paidAt: "2000-06-09T18:40:00.000Z",
      total: "200.00",
      inWindow: true,
    },
    {
      label: "10 June 00:00:00.000 IST exactly",
      paidAt: "2000-06-09T18:30:00.000Z",
      total: "400.00",
      inWindow: true,
    },
    {
      label: "10 June 23:59:59.999 IST",
      paidAt: "2000-06-10T18:29:59.999Z",
      total: "800.00",
      inWindow: true,
    },
    {
      label: "after window, 00:00 IST on 11 June",
      paidAt: "2000-06-10T18:30:00.000Z",
      total: "60.00",
      inWindow: false,
    },
  ];

  beforeAll(async () => {
    ctx = await createTestContext();
    const customer = await ctx.prisma.user.create({
      data: { email: EMAIL, passwordHash: "not-used", firstName: "Timezone" },
    });
    customerId = customer.id;
    for (const [index, sale] of SALES.entries()) {
      await ctx.prisma.order.create({
        data: {
          orderNumber: `JWL-TZ-${RUN}-${index}`,
          userId: customerId,
          status: "PAID",
          subtotal: sale.total,
          totalAmount: sale.total,
          shippingAddress: { fullName: "Test" },
          paidAt: new Date(sale.paidAt),
        },
      });
    }
  });

  afterAll(async () => {
    await ctx.prisma.order.deleteMany({ where: { userId: customerId } });
    await ctx.prisma.user.deleteMany({ where: { id: customerId } });
    await ctx.prisma.$disconnect();
    await ctx.app.close();
  });

  it("files each sale under the India calendar day it was paid on", async () => {
    const service = ctx.app.get(AnalyticsService, { strict: false });
    const view = await service.overview(2, RANGE_NOW);

    expect(view.range).toEqual({ from: "2000-06-09", to: "2000-06-10", days: 2 });
    expect(view.daily).toEqual([
      { date: "2000-06-09", orders: 1, revenue: "100.00" },
      { date: "2000-06-10", orders: 3, revenue: "1400.00" },
    ]);
  });

  it("counts only sales inside the window in the totals", async () => {
    const service = ctx.app.get(AnalyticsService, { strict: false });
    const view = await service.overview(2, RANGE_NOW);

    const expected = SALES.filter((sale) => sale.inWindow);
    const total = expected.reduce((sum, sale) => sum + Number(sale.total), 0);
    expect(view.totals.orders).toBe(expected.length);
    expect(view.totals.revenue).toBe(total.toFixed(2));
  });
});

/**
 * Units sold and top products use the same India-day window as the daily rows. Orders sit exactly on
 * and either side of both window edges, each with a distinct power-of-two quantity, so any order
 * counted by mistake changes the total. Product B appears only outside the window, so it must not
 * appear in top products at all. The window is in 2001, so no other suite's orders fall inside it.
 */
describe("Analytics units sold and top products at India day boundaries", () => {
  const NOW = new Date("2001-03-10T00:30:00+05:30");
  const CUSTOMER_EMAIL = `e2e-${RUN}-units@example.com`;
  const UNIT_PRICE = "100.00";
  const SLUG_A = `boundary-a-${RUN}`;
  const SLUG_B = `boundary-b-${RUN}`;
  let ctx: TestContext;
  let customerId = "";
  let productAId = "";
  let productBId = "";

  // Each order: when it was paid (UTC), the product it holds, its quantity, and whether it counts.
  const ORDERS = [
    {
      label: "8 Mar 23:59:59.999 IST, before window",
      paidAt: "2001-03-08T18:29:59.999Z",
      product: "B",
      quantity: 16,
      inWindow: false,
    },
    {
      label: "9 Mar 23:50 IST",
      paidAt: "2001-03-09T18:20:00.000Z",
      product: "A",
      quantity: 1,
      inWindow: true,
    },
    {
      label: "10 Mar 00:10 IST",
      paidAt: "2001-03-09T18:40:00.000Z",
      product: "A",
      quantity: 2,
      inWindow: true,
    },
    {
      label: "10 Mar 00:00:00.000 IST, exactly at window start",
      paidAt: "2001-03-09T18:30:00.000Z",
      product: "A",
      quantity: 4,
      inWindow: true,
    },
    {
      label: "10 Mar 23:59:59.999 IST, window end",
      paidAt: "2001-03-10T18:29:59.999Z",
      product: "A",
      quantity: 8,
      inWindow: true,
    },
    {
      label: "11 Mar 00:00:00.000 IST, after window",
      paidAt: "2001-03-10T18:30:00.000Z",
      product: "B",
      quantity: 32,
      inWindow: false,
    },
  ] as const;

  const productData = (label: "A" | "B", slug: string) => ({
    sku: `BOUNDARY-${label}-${RUN}`,
    slug,
    name: `Boundary ${label}`,
    description: "Test product",
    price: UNIT_PRICE,
    status: "ACTIVE" as const,
  });

  beforeAll(async () => {
    ctx = await createTestContext();
    const customer = await ctx.prisma.user.create({
      data: { email: CUSTOMER_EMAIL, passwordHash: "not-used", firstName: "Units" },
    });
    customerId = customer.id;
    const productA = await ctx.prisma.product.create({ data: productData("A", SLUG_A) });
    const productB = await ctx.prisma.product.create({ data: productData("B", SLUG_B) });
    productAId = productA.id;
    productBId = productB.id;

    for (const [index, order] of ORDERS.entries()) {
      const product = order.product === "A" ? productA : productB;
      const lineTotal = (Number(UNIT_PRICE) * order.quantity).toFixed(2);
      await ctx.prisma.order.create({
        data: {
          orderNumber: `JWL-UNITS-${RUN}-${index}`,
          userId: customerId,
          status: "PAID",
          subtotal: lineTotal,
          totalAmount: lineTotal,
          shippingAddress: { fullName: "Test" },
          paidAt: new Date(order.paidAt),
          items: {
            create: [
              {
                productId: product.id,
                sku: product.sku,
                name: product.name,
                unitPrice: UNIT_PRICE,
                quantity: order.quantity,
                lineTotal,
              },
            ],
          },
        },
      });
    }
  });

  afterAll(async () => {
    await ctx.prisma.order.deleteMany({ where: { userId: customerId } });
    await ctx.prisma.product.deleteMany({ where: { id: { in: [productAId, productBId] } } });
    await ctx.prisma.user.deleteMany({ where: { id: customerId } });
    await ctx.prisma.$disconnect();
    await ctx.app.close();
  });

  it("counts units sold only for orders inside the window, at both edges", async () => {
    const service = ctx.app.get(AnalyticsService, { strict: false });
    const view = await service.overview(2, NOW);

    expect(view.range).toEqual({ from: "2001-03-09", to: "2001-03-10", days: 2 });
    const included = ORDERS.filter((order) => order.inWindow);
    const expectedUnits = included.reduce((sum, order) => sum + order.quantity, 0);
    expect(expectedUnits).toBe(15);
    expect(view.totals.unitsSold).toBe(expectedUnits);
  });

  it("ranks only products sold inside the window, with the correct units and revenue", async () => {
    const service = ctx.app.get(AnalyticsService, { strict: false });
    const view = await service.overview(2, NOW);

    // Product B sold only outside the window, so it must not appear. Revenue is 100 per unit.
    expect(view.topProducts).toEqual([
      expect.objectContaining({
        productId: productAId,
        slug: SLUG_A,
        unitsSold: 15,
        revenue: "1500.00",
      }),
    ]);
    expect(view.totals.orders).toBe(4);
    expect(view.totals.revenue).toBe("1500.00");
  });
});

async function signInAdmin(ctx: TestContext): Promise<string> {
  // Kept short: email addresses allow at most 64 characters before the @.
  const email = `e2e-analytics-admin-${RUN}-${randomUUID().slice(0, 12)}@example.com`;
  const register = await ctx.http.post(`${API}/auth/register`, {
    email,
    password: PASSWORD,
    phone: uniquePhone(),
    firstName: "Admin",
  });
  if (register.status !== 201) {
    throw new Error(
      `Registration failed for the admin test account: ${JSON.stringify(register.body)}`,
    );
  }
  await ctx.prisma.user.update({ where: { email }, data: { role: "ADMIN" } });
  const login = await ctx.http.post(`${API}/auth/login`, { email, password: PASSWORD }).expect(200);
  return (login.body as ApiBody<{ accessToken: string }>).data.accessToken;
}
