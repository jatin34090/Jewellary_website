import "reflect-metadata";

import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { API, createTestContext, type ApiBody, type TestContext } from "./support/app";
import type {
  CreateGatewayOrderInput,
  GatewayOrder,
  GatewayPayment,
  GatewayRefund,
  PaymentGateway,
} from "../src/modules/payments/razorpay.client";
import { PaymentsService } from "../src/modules/payments/payments.service";
import { ShipmentsService } from "../src/modules/shipping/shipments.service";
import { ShiprocketClient } from "../src/modules/shipping/shiprocket.client";
import { uniquePhone } from "./support/phone";

const KEY_ID = "rzp_test_shipments";
const KEY_SECRET = "shipments-key-secret";
const PASSWORD = "Correct-horse-1";
const RUN = randomUUID().slice(0, 8);

class FakeGateway implements PaymentGateway {
  readonly keyId = KEY_ID;
  private counter = 0;

  createOrder(input: CreateGatewayOrderInput): Promise<GatewayOrder> {
    this.counter += 1;
    return Promise.resolve({
      id: `order_ship${RUN}${this.counter}`,
      amount: input.amountPaise,
      currency: input.currency,
    });
  }

  fetchPayment(): Promise<GatewayPayment> {
    return Promise.reject(new Error("Not used by shipment tests"));
  }

  refundPayment(): Promise<GatewayRefund> {
    return Promise.reject(new Error("Not used by shipment tests"));
  }

  fetchRefund(): Promise<GatewayRefund> {
    return Promise.reject(new Error("Not used by shipment tests"));
  }

  listPaymentRefunds(): Promise<GatewayRefund[]> {
    return Promise.reject(new Error("Not used by shipment tests"));
  }
}

interface CheckoutOrderData {
  order: { orderNumber: string };
  payment: { razorpayOrderId: string; amount: number };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("Shipment booking", () => {
  let ctx: TestContext;
  let customerToken = "";
  let addressId = "";
  let adminToken = "";
  const userIds: string[] = [];
  const productIds: string[] = [];

  beforeAll(async () => {
    ctx = await createTestContext({
      gateway: new FakeGateway(),
      env: {
        RAZORPAY_KEY_ID: KEY_ID,
        RAZORPAY_KEY_SECRET: KEY_SECRET,
        RAZORPAY_WEBHOOK_SECRET: "shipments-webhook-secret",
        SHIPROCKET_EMAIL: "shipments-test@example.test",
        SHIPROCKET_PASSWORD: "shipments-test-password",
        SHIPROCKET_PICKUP_LOCATION: "Test Pickup",
        ORDER_SWEEP_INTERVAL_MS: "3600000",
        ORDER_RESERVATION_MINUTES: "30",
      },
    });
    await ctx.app.listen(0);

    const customer = await register(`e2e-ship-buyer-${RUN}@example.com`);
    customerToken = customer.token;
    userIds.push(customer.id);

    const adminEmail = `e2e-ship-admin-${RUN}@example.com`;
    const admin = await register(adminEmail);
    userIds.push(admin.id);
    await ctx.prisma.user.update({ where: { id: admin.id }, data: { role: "ADMIN" } });
    adminToken = (
      (
        await ctx.http
          .post(`${API}/auth/login`, { email: adminEmail, password: PASSWORD })
          .expect(200)
      ).body as ApiBody<{ accessToken: string }>
    ).data.accessToken;

    const address = await ctx.http
      .post(
        `${API}/addresses`,
        {
          fullName: "Asha Rao",
          phone: "+919876543210",
          line1: "12 Lake Road",
          city: "Kolkata",
          state: "West Bengal",
          postalCode: "700016",
        },
        customerToken,
      )
      .expect(201);
    addressId = (address.body as ApiBody<{ id: string }>).data.id;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    const orders = await ctx.prisma.order.findMany({
      where: { userId: { in: userIds } },
      select: { id: true },
    });
    const orderIds = orders.map((order) => order.id);
    const payments = await ctx.prisma.payment.findMany({
      where: { orderId: { in: orderIds } },
      select: { id: true },
    });
    await ctx.prisma.auditLog.deleteMany({
      where: { entityId: { in: payments.map((payment) => payment.id) } },
    });
    await ctx.prisma.shipment.deleteMany({ where: { orderId: { in: orderIds } } });
    await ctx.prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } });
    await ctx.prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await ctx.prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await ctx.prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await ctx.prisma.$disconnect();
    await ctx.app.close();
  });

  async function register(email: string): Promise<{ id: string; token: string }> {
    const res = await ctx.http
      .post(`${API}/auth/register`, {
        email,
        password: PASSWORD,
        phone: uniquePhone(),
        firstName: "Ship",
      })
      .expect(201);
    const data = (res.body as ApiBody<{ accessToken: string; user: { id: string } }>).data;
    return { id: data.user.id, token: data.accessToken };
  }

  /** Creates a product, places an order for it and records a capture, so the order is PAID. */
  async function placePaidOrder(key: string): Promise<{ orderNumber: string; orderId: string }> {
    const sku = `SHIP-${RUN}-${key}`;
    const product = await ctx.http
      .post(
        `${API}/admin/products`,
        {
          sku,
          name: "Shipment Test Ring",
          slug: sku.toLowerCase(),
          description: "Shipment booking test product",
          price: "400.00",
          status: "ACTIVE",
          initialStock: 10,
        },
        adminToken,
      )
      .expect(201);
    const productId = (product.body as ApiBody<{ id: string }>).data.id;
    productIds.push(productId);

    const placed = await ctx.http
      .post(
        `${API}/checkout/orders`,
        { items: [{ productId, quantity: 1 }], addressId },
        customerToken,
      )
      .set("Idempotency-Key", `key-${RUN}-${key}`)
      .expect(201);
    const data = (placed.body as ApiBody<CheckoutOrderData>).data;

    await ctx.prisma.$transaction((tx) =>
      ctx.app.get(PaymentsService).applyCapture(
        {
          providerOrderId: data.payment.razorpayOrderId,
          providerPaymentId: `pay_ship_${RUN}_${key}`,
          paymentStatus: "CAPTURED",
          method: "upi",
        },
        tx,
      ),
    );
    const order = await ctx.prisma.order.findUniqueOrThrow({
      where: { orderNumber: data.order.orderNumber },
    });
    expect(order.status).toBe("PAID");
    return { orderNumber: data.order.orderNumber, orderId: order.id };
  }

  it("books one courier order when two bookings of the same paid order run at once", async () => {
    const { orderId } = await placePaidOrder("concurrent");
    const createOrder = vi
      .spyOn(ShiprocketClient.prototype, "createOrder")
      .mockImplementation(async () => {
        await sleep(200);
        return { shipment_id: 9001 };
      });
    const assignAwb = vi
      .spyOn(ShiprocketClient.prototype, "assignAwb")
      .mockResolvedValue({ awb_code: "AWB-CONCURRENT", courier_name: "Test Courier" });

    const shipments = ctx.app.get(ShipmentsService);
    await Promise.all([shipments.bookPaidOrder(orderId), shipments.bookPaidOrder(orderId)]);

    expect(createOrder).toHaveBeenCalledTimes(1);
    expect(assignAwb).toHaveBeenCalledTimes(1);
    const rows = await ctx.prisma.shipment.findMany({ where: { orderId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.awbCode).toBe("AWB-CONCURRENT");
    expect(rows[0]?.providerShipmentId).toBe("9001");
  });

  it("retries a failed AWB assignment without creating a second courier order", async () => {
    const { orderId } = await placePaidOrder("retry");
    const createOrder = vi
      .spyOn(ShiprocketClient.prototype, "createOrder")
      .mockResolvedValue({ shipment_id: 9002 });
    const assignAwb = vi
      .spyOn(ShiprocketClient.prototype, "assignAwb")
      .mockRejectedValueOnce(new Error("AWB temporarily unavailable"))
      .mockResolvedValueOnce({ awb_code: "AWB-RETRY", courier_name: "Test Courier" });

    const shipments = ctx.app.get(ShipmentsService);
    await shipments.bookPaidOrder(orderId);
    const afterFailure = await ctx.prisma.shipment.findFirstOrThrow({ where: { orderId } });
    expect(afterFailure.awbCode).toBeNull();
    expect(afterFailure.providerShipmentId).toBe("9002");
    expect(afterFailure.bookingAttempts).toBe(1);
    expect(afterFailure.lastError).toContain("AWB temporarily unavailable");

    await shipments.bookPaidOrder(orderId);
    const booked = await ctx.prisma.shipment.findMany({ where: { orderId } });
    expect(booked).toHaveLength(1);
    expect(booked[0]?.awbCode).toBe("AWB-RETRY");
    expect(booked[0]?.bookingAttempts).toBe(2);
    expect(booked[0]?.lastError).toBeNull();
    // The courier order was created once. The retry reused its shipment id.
    expect(createOrder).toHaveBeenCalledTimes(1);
    expect(assignAwb).toHaveBeenCalledTimes(2);
  });
});
