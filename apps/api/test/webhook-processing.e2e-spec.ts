import "reflect-metadata";

import { createHmac, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import request from "supertest";
import type { Server } from "node:http";

import type { AppPrismaClient, Prisma } from "@jewellery/database";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { API, createTestContext, type ApiBody, type TestContext } from "./support/app";
import type {
  CreateGatewayOrderInput,
  GatewayOrder,
  GatewayPayment,
  GatewayRefund,
  PaymentGateway,
} from "../src/modules/payments/razorpay.client";
import { PaymentsService, isLockTimeout } from "../src/modules/payments/payments.service";
import { OrderExpiryService } from "../src/modules/orders/order-expiry.service";
import { PRISMA } from "../src/prisma/prisma.module";
import { ShipmentsService } from "../src/modules/shipping/shipments.service";
import { uniquePhone } from "./support/phone";

// Fake Razorpay settings for this suite only.
const KEY_ID = "rzp_test_p3";
const KEY_SECRET = "p3-key-secret";
const WEBHOOK_SECRET = "p3-webhook-secret";
const PASSWORD = "Correct-horse-1";

const RUN = randomUUID().slice(0, 8);
/** Trigger and function names created by this suite. Each is dropped in afterEach. */
const TRIGGERS: { table: string; trigger: string; fn: string }[] = [];

class FakeGateway implements PaymentGateway {
  readonly keyId = KEY_ID;
  private readonly amounts = new Map<string, number>();
  private counter = 0;

  createOrder(input: CreateGatewayOrderInput): Promise<GatewayOrder> {
    this.counter += 1;
    const id = `order_p3${RUN}${this.counter}`;
    this.amounts.set(id, input.amountPaise);
    return Promise.resolve({ id, amount: input.amountPaise, currency: input.currency });
  }

  fetchPayment(): Promise<GatewayPayment> {
    return Promise.reject(new Error("Not used by webhook tests"));
  }

  refundPayment(): Promise<GatewayRefund> {
    return Promise.reject(new Error("Refunds are covered in refunds.e2e-spec.ts"));
  }

  fetchRefund(): Promise<GatewayRefund> {
    return Promise.reject(new Error("Refunds are covered in refunds.e2e-spec.ts"));
  }

  listPaymentRefunds(): Promise<GatewayRefund[]> {
    return Promise.reject(new Error("Refunds are covered in refunds.e2e-spec.ts"));
  }
}

interface CheckoutOrderData {
  order: { orderNumber: string; status: string; total: string };
  payment: { razorpayOrderId: string; amount: number; currency: string };
}

function sign(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** A promise a test resolves from inside a held transaction, to know the lock is really taken. */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/**
 * Turns a promise into its settled result, so a failure is recorded and never raised before the
 * cleanup in a finally block has awaited it.
 */
function settle<T>(promise: Promise<T>): Promise<PromiseSettledResult<T>> {
  return Promise.allSettled([promise]).then(([result]) => result);
}

/** Returns a settled value, or throws its reason as an Error. A non-Error reason is wrapped as `cause`. */
function unwrapSettled<T>(result: PromiseSettledResult<T>): T {
  if (result.status === "fulfilled") return result.value;
  const reason = result.reason as unknown;
  throw reason instanceof Error ? reason : new Error(String(reason), { cause: reason });
}

interface WebhookData {
  received: boolean;
  duplicate: boolean;
}

/** The success body of a webhook delivery (the API wraps successful responses in `data`). */
function webhookData(res: request.Response): WebhookData {
  return (res.body as ApiBody<WebhookData>).data;
}

/** One pg_stat_activity row, as read by the lock-timeout diagnostics. */
interface PgActivity {
  pid: number;
  state: string | null;
  wait_event_type: string | null;
  wait_event: string | null;
  query: string | null;
}

/** One pg_locks row, as read when the webhook's UPDATE is waiting. */
interface PgLock {
  pid: number;
  locktype: string;
  mode: string;
  granted: boolean;
  relation: string | null;
  transactionid: string | null;
}

/** The one private method the diagnostics wrap. Read by name only; the code itself is not changed. */
type PaymentsInternals = { processEventIn: (...args: unknown[]) => Promise<unknown> };

/**
 * Wraps the webhook's transaction client for the diagnostics. It passes every call through unchanged.
 * After the application's `SET LOCAL lock_timeout` runs, it reads the setting back on the same
 * connection, which shows whether the timeout was actually applied. That read takes no table lock.
 */
function observeWebhookTransaction(
  tx: Prisma.TransactionClient,
  diag: Record<string, unknown>,
): Prisma.TransactionClient {
  return new Proxy(tx, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target) as unknown;
      if (typeof value !== "function") return value;
      const method = value as (...args: unknown[]) => Promise<unknown>;
      if (prop !== "$executeRaw") return method.bind(target);
      return async (strings: TemplateStringsArray, ...values: unknown[]) => {
        const result = await method.call(target, strings, ...values);
        if (strings.join("").includes("SET LOCAL lock_timeout")) {
          const [row] = await target.$queryRaw<
            { s: string }[]
          >`SELECT current_setting('lock_timeout') AS s`;
          diag.webhookLockTimeoutAfterSet = row?.s;
        }
        return result;
      };
    },
  });
}

/** Removes connection strings and credential-looking values before anything is written to disk. */
function redact(text: string): string {
  return text
    .replace(/postgres(ql)?:\/\/\S+/gi, "[redacted-url]")
    .replace(/(password|secret|token|authorization)(["'\s:=]+)[^\s",}]+/gi, "$1$2[redacted]");
}

/**
 * Turns an error, including nested fields such as Prisma's `meta.driverAdapterError`, into plain data.
 * Own properties are kept, so fields that are not enumerable (message, stack) are included.
 */
function serializeError(value: unknown, depth = 0): unknown {
  if (depth > 8) return "[depth limit]";
  if (value instanceof Error) {
    const out: Record<string, unknown> = { name: value.name, type: value.constructor.name };
    for (const key of Object.getOwnPropertyNames(value)) {
      out[key] = serializeError((value as unknown as Record<string, unknown>)[key], depth + 1);
    }
    return out;
  }
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "string") return redact(value);
  if (Array.isArray(value)) return value.map((item) => serializeError(item, depth + 1));
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = serializeError(item, depth + 1);
    return out;
  }
  return value;
}

/** Writes diagnostics to the OS temp folder (outside the repository) and returns the file path. */
function writeDiagnostics(name: string, diag: unknown): string {
  const dir = join(tmpdir(), "p3-lock-diagnostics");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${name}-${RUN}-${Date.now()}.json`);
  writeFileSync(file, redact(JSON.stringify(serializeError(diag), null, 2)));
  return file;
}

/** A payment.captured delivery. `overrides` can remove or change fields for the status tests. */
function capturedEvent(
  paymentId: string,
  orderId: string,
  amount: number,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    event: "payment.captured",
    payload: {
      payment: {
        entity: {
          id: paymentId,
          order_id: orderId,
          amount,
          currency: "INR",
          status: "captured",
          method: "upi",
          ...overrides,
        },
      },
    },
  };
}

describe("Webhook processing: transactions, claims and recovery", () => {
  let ctx: TestContext;
  const server = (): Server => ctx.app.getHttpServer() as Server;
  let adminToken = "";
  let customerToken = "";
  let customerEmail = "";
  let addressId = "";
  let productId = "";
  const productIds: string[] = [];
  const userIds: string[] = [];

  beforeAll(async () => {
    ctx = await createTestContext({
      gateway: new FakeGateway(),
      env: {
        RAZORPAY_KEY_ID: KEY_ID,
        RAZORPAY_KEY_SECRET: KEY_SECRET,
        RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
        ORDER_SWEEP_INTERVAL_MS: "3600000",
        ORDER_RESERVATION_MINUTES: "30",
      },
    });
    // Listen once. Concurrent supertest requests against a server that is not listening each try to
    // start and close it, which breaks overlapping requests.
    await ctx.app.listen(0);

    customerEmail = `e2e-p3-buyer-${RUN}@example.com`;
    const customer = await register(customerEmail);
    customerToken = customer.token;
    userIds.push(customer.id);

    const adminEmail = `e2e-p3-admin-${RUN}@example.com`;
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

    productId = await createProduct(`P3-${RUN}-A`, 50);

    const address = await ctx.http
      .post(
        `${API}/addresses`,
        {
          fullName: "Meera Iyer",
          phone: "+919876543210",
          line1: "4 Park Street",
          city: "Kolkata",
          state: "West Bengal",
          postalCode: "700016",
        },
        customerToken,
      )
      .expect(201);
    addressId = (address.body as ApiBody<{ id: string }>).data.id;
  });

  afterEach(async () => {
    // Remove every fault injected by a test, even if the test failed part-way.
    for (const { table, trigger, fn } of TRIGGERS.splice(0)) {
      await ctx.prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${trigger} ON "${table}"`);
      await ctx.prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fn}()`);
    }
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    const prisma: AppPrismaClient = ctx.prisma;
    const payments = await prisma.payment.findMany({
      where: { order: { userId: { in: userIds } } },
      select: { id: true },
    });
    // Only rows whose event id carries this run's id. Legacy rows and other data are not matched.
    await prisma.webhookEvent.deleteMany({ where: { eventId: { startsWith: `p3-${RUN}-` } } });
    await prisma.auditLog.deleteMany({
      where: { entityId: { in: payments.map((payment) => payment.id) } },
    });
    await prisma.payment.deleteMany({ where: { order: { userId: { in: userIds } } } });
    await prisma.shipment.deleteMany({ where: { order: { userId: { in: userIds } } } });
    await prisma.order.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
    await ctx.app.close();
  });

  // ---------- helpers ----------

  async function register(email: string): Promise<{ id: string; token: string }> {
    const res = await ctx.http
      .post(`${API}/auth/register`, {
        email,
        password: PASSWORD,
        phone: uniquePhone(),
        firstName: "P3",
      })
      .expect(201);
    const data = (res.body as ApiBody<{ accessToken: string; user: { id: string } }>).data;
    return { id: data.user.id, token: data.accessToken };
  }

  async function createProduct(sku: string, stock: number): Promise<string> {
    const res = await ctx.http
      .post(
        `${API}/admin/products`,
        {
          sku,
          name: "P3 Test Ring",
          slug: sku.toLowerCase(),
          description: "Webhook processing test product",
          price: "400.00",
          status: "ACTIVE",
          initialStock: stock,
        },
        adminToken,
      )
      .expect(201);
    const id = (res.body as ApiBody<{ id: string }>).data.id;
    productIds.push(id);
    return id;
  }

  /** Creates a pending order for a product (default: the suite product) and returns its Razorpay order. */
  async function placePending(
    key: string,
    product: string = productId,
  ): Promise<CheckoutOrderData> {
    const res = await ctx.http
      .post(
        `${API}/checkout/orders`,
        { items: [{ productId: product, quantity: 1 }], addressId },
        customerToken,
      )
      .set("Idempotency-Key", key)
      .expect(201);
    return (res.body as ApiBody<CheckoutOrderData>).data;
  }

  async function stock(): Promise<{ onHand: number; reserved: number; salesCount: number }> {
    const inventory = await ctx.prisma.inventory.findFirstOrThrow({
      where: { variant: { productId } },
    });
    const product = await ctx.prisma.product.findUniqueOrThrow({ where: { id: productId } });
    return {
      onHand: inventory.quantityOnHand,
      reserved: inventory.quantityReserved,
      salesCount: product.salesCount,
    };
  }

  /**
   * Sends one webhook delivery. It is async so the request starts when called, not when awaited:
   * overlapping tests depend on that timing.
   */
  async function deliver(
    eventId: string,
    payload: Record<string, unknown>,
  ): Promise<request.Response> {
    const body = JSON.stringify(payload);
    return request(server())
      .post(`${API}/webhooks/razorpay`)
      .set("Content-Type", "application/json")
      .set({
        "X-Razorpay-Signature": sign(WEBHOOK_SECRET, body),
        "X-Razorpay-Event-Id": eventId,
      })
      .send(body);
  }

  async function paymentFor(razorpayOrderId: string) {
    return ctx.prisma.payment.findUniqueOrThrow({ where: { providerOrderId: razorpayOrderId } });
  }

  async function auditCount(action: string, paymentId: string): Promise<number> {
    return ctx.prisma.auditLog.count({ where: { action, entityId: paymentId } });
  }

  async function eventRow(eventId: string) {
    return ctx.prisma.webhookEvent.findUnique({
      where: { provider_eventId: { provider: "razorpay", eventId } },
    });
  }

  /** Adds a test-only trigger. Names are derived from RUN, so they cannot collide across runs. */
  async function addTrigger(
    table: "AuditLog" | "WebhookEvent",
    timing: "BEFORE INSERT" | "BEFORE UPDATE",
    name: string,
    condition: string,
    action: string,
  ): Promise<void> {
    const fn = `p3_${name}_${RUN}_fn`;
    const trigger = `p3_${name}_${RUN}_trg`;
    TRIGGERS.push({ table, trigger, fn });
    await ctx.prisma.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $body$
      BEGIN
        IF ${condition} THEN
          ${action}
        END IF;
        RETURN NEW;
      END
      $body$`);
    await ctx.prisma.$executeRawUnsafe(
      `CREATE TRIGGER ${trigger} ${timing} ON "${table}" FOR EACH ROW EXECUTE FUNCTION ${fn}()`,
    );
  }

  /** Raises an error with the given SQLSTATE when a webhook writes an audit row for `paymentId`. */
  function auditFailure(paymentId: string, sqlstate: string): Promise<void> {
    return addTrigger(
      "AuditLog",
      "BEFORE INSERT",
      "audit_fail",
      `NEW.changes->>'capturedPaymentId' = '${paymentId}'`,
      `RAISE EXCEPTION 'p3 injected audit failure' USING ERRCODE = '${sqlstate}';`,
    );
  }

  /** Raises an error when the event with `eventId` is marked processed: the last write before commit. */
  function finalUpdateFailure(eventId: string): Promise<void> {
    return addTrigger(
      "WebhookEvent",
      "BEFORE UPDATE",
      "final_fail",
      `NEW."eventId" = '${eventId}' AND NEW."processedAt" IS NOT NULL`,
      `RAISE EXCEPTION 'p3 injected failure at final update' USING ERRCODE = 'P0001';`,
    );
  }

  // ---------- 1. first delivery and completed duplicate ----------

  it("processes a first delivery, records it as completed, and answers a completed duplicate with 200", async () => {
    const data = await placePending(`key-${RUN}-first`);
    const orderId = data.payment.razorpayOrderId;
    const paymentId = `pay_p3first${RUN}`;
    const eventId = `p3-${RUN}-first`;

    const first = await deliver(eventId, capturedEvent(paymentId, orderId, data.payment.amount));
    expect(first.status).toBe(200);
    expect(webhookData(first)).toEqual({ received: true, duplicate: false });

    const duplicate = await deliver(
      eventId,
      capturedEvent(paymentId, orderId, data.payment.amount),
    );
    expect(duplicate.status).toBe(200);
    expect(webhookData(duplicate)).toEqual({ received: true, duplicate: true });

    const row = await eventRow(eventId);
    expect(row?.processedAt).not.toBeNull();
    const payment = await paymentFor(orderId);
    expect(payment.providerPaymentId).toBe(paymentId);
    const order = await ctx.prisma.order.findUniqueOrThrow({
      where: { orderNumber: data.order.orderNumber },
    });
    expect(order.status).toBe("PAID");
  });

  // ---------- 2. concurrent duplicate with real overlap ----------

  it("answers a concurrent duplicate 409 at once while the first delivery holds the event lock, then 200 after it commits", async () => {
    const data = await placePending(`key-${RUN}-overlap`);
    const orderId = data.payment.razorpayOrderId;
    const paymentId = `pay_p3overlap${RUN}`;
    const eventId = `p3-${RUN}-overlap`;

    // Hold the first delivery inside its transaction (and so its advisory lock), just before processedAt.
    await finalUpdateSlowdown(eventId, 3000);

    const firstCall = deliver(eventId, capturedEvent(paymentId, orderId, data.payment.amount));
    await sleep(300); // the first delivery is now inside its transaction, holding the event lock
    const duplicateStarted = Date.now();
    const duplicate = await deliver(
      eventId,
      capturedEvent(paymentId, orderId, data.payment.amount),
    );
    const duplicateElapsed = Date.now() - duplicateStarted;
    const first = await firstCall;

    // Refused at once, not after waiting for the first transaction (which sleeps for 3 s).
    expect(duplicate.status).toBe(409);
    expect((duplicate.body as { error: { message: string } }).error.message).toBe(
      "Webhook event is still being processed",
    );
    expect(duplicateElapsed).toBeLessThan(1500);
    expect(first.status).toBe(200);
    expect(webhookData(first)).toEqual({ received: true, duplicate: false });

    // After the first commits, a later delivery of the same event is a completed duplicate.
    const later = await deliver(eventId, capturedEvent(paymentId, orderId, data.payment.amount));
    expect(later.status).toBe(200);
    expect(webhookData(later)).toEqual({ received: true, duplicate: true });
    expect((await paymentFor(orderId)).providerPaymentId).toBe(paymentId);
  }, 30_000);

  it("releases the event lock on rollback, so a retry after a failed first attempt processes the event", async () => {
    const data = await placePending(`key-${RUN}-rollbackretry`);
    const orderId = data.payment.razorpayOrderId;
    const paymentId = `pay_p3rollback${RUN}`;
    const eventId = `p3-${RUN}-rollbackretry`;

    // The first attempt fails at its final update and rolls back, lock included.
    await finalUpdateFailure(eventId);
    const failed = await deliver(eventId, capturedEvent(paymentId, orderId, data.payment.amount));
    expect(failed.status).toBe(500);
    expect(await eventRow(eventId)).toBeNull();

    // The retry is not refused: the rolled-back attempt no longer holds the lock.
    await ctx.prisma.$executeRawUnsafe(
      `DROP TRIGGER IF EXISTS p3_final_fail_${RUN}_trg ON "WebhookEvent"`,
    );
    const retry = await deliver(eventId, capturedEvent(paymentId, orderId, data.payment.amount));
    expect(retry.status).toBe(200);
    expect(webhookData(retry)).toEqual({ received: true, duplicate: false });
    expect((await eventRow(eventId))?.processedAt).not.toBeNull();
    expect((await paymentFor(orderId)).providerPaymentId).toBe(paymentId);
  });

  it("processes different event ids independently while one of them holds its lock", async () => {
    const productB = await createProduct(`P3-${RUN}-B`, 50);
    const dataA = await placePending(`key-${RUN}-indepA`);
    const dataB = await placePending(`key-${RUN}-indepB`, productB);
    const eventA = `p3-${RUN}-indepA`;
    const eventB = `p3-${RUN}-indepB`;

    // Event A is held inside its transaction. Event B is for a different order and product.
    await finalUpdateSlowdown(eventA, 3000);
    const slowA = deliver(
      eventA,
      capturedEvent(`pay_p3indepA${RUN}`, dataA.payment.razorpayOrderId, dataA.payment.amount),
    );
    await sleep(300);
    const startedB = Date.now();
    const resB = await deliver(
      eventB,
      capturedEvent(`pay_p3indepB${RUN}`, dataB.payment.razorpayOrderId, dataB.payment.amount),
    );
    const elapsedB = Date.now() - startedB;
    const resA = await slowA;

    expect(resB.status).toBe(200);
    expect(webhookData(resB)).toEqual({ received: true, duplicate: false });
    expect(elapsedB).toBeLessThan(1500);
    expect(resA.status).toBe(200);
    expect(webhookData(resA)).toEqual({ received: true, duplicate: false });
    expect((await paymentFor(dataB.payment.razorpayOrderId)).providerPaymentId).toBe(
      `pay_p3indepB${RUN}`,
    );
  }, 30_000);

  it("leaves a legacy row without processedAt untouched and answers 409, with no automatic repair", async () => {
    const data = await placePending(`key-${RUN}-legacy`);
    const orderId = data.payment.razorpayOrderId;
    const paymentId = `pay_p3legacy${RUN}`;
    const eventId = `p3-${RUN}-legacy`;
    const legacy = await ctx.prisma.webhookEvent.create({
      data: {
        provider: "razorpay",
        eventId,
        eventType: "payment.captured",
        payload: { legacy: true },
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    });
    const before = await stock();

    const res = await deliver(eventId, capturedEvent(paymentId, orderId, data.payment.amount));
    expect(res.status).toBe(409);
    expect((res.body as { error: { message: string } }).error.message).toBe(
      "Webhook event is awaiting operator resolution",
    );

    // Byte-for-byte the same row: not updated, not deleted, not re-claimed.
    const after = await ctx.prisma.webhookEvent.findMany({ where: { eventId } });
    expect(after).toHaveLength(1);
    expect(after[0]).toEqual(legacy);
    expect(after[0]?.processedAt).toBeNull();
    const payment = await paymentFor(orderId);
    expect(payment.providerPaymentId).toBeNull();
    expect(await stock()).toEqual(before);
  });

  it("runs the event lock inside the webhook's single transaction, with no extra transaction", async () => {
    const data = await placePending(`key-${RUN}-nosep`);
    const orderId = data.payment.razorpayOrderId;
    const paymentId = `pay_p3nosep${RUN}`;
    const eventId = `p3-${RUN}-nosep`;
    // Courier booking runs after commit and is outside this check. Stub it to isolate the lock path.
    vi.spyOn(ctx.app.get(ShipmentsService), "bookPaidOrder").mockResolvedValue(undefined);
    // The app's own client (the one the webhook service uses), not the test's separate client.
    // Raw calls made on the transaction client are not counted here: they go through the same
    // delegate. Their placement is shown by the behavioural tests (an in-flight 409 and a rollback
    // release), which would fail if the lock lived in a separate, already committed transaction.
    const appPrisma = ctx.app.get<AppPrismaClient>(PRISMA);
    const txSpy = vi.spyOn(appPrisma, "$transaction");

    const res = await deliver(eventId, capturedEvent(paymentId, orderId, data.payment.amount));
    expect(res.status).toBe(200);
    expect(txSpy).toHaveBeenCalledTimes(1);
  });

  /** Slows the transaction of one event right before its processedAt update. */
  async function finalUpdateSlowdown(eventId: string, ms: number): Promise<void> {
    await addTrigger(
      "WebhookEvent",
      "BEFORE UPDATE",
      "slow",
      `NEW."eventId" = '${eventId}'`,
      `PERFORM pg_sleep(${ms / 1000});`,
    );
  }

  // ---------- 3. lock timeout: SQLSTATE mapping and rollback ----------

  it("returns 409 and rolls back a delivery whose order lock times out, with a real lock held by another transaction", async () => {
    const data = await placePending(`key-${RUN}-locktimeout`);
    const orderId = data.payment.razorpayOrderId;
    const paymentId = `pay_p3lock${RUN}`;
    const eventId = `p3-${RUN}-locktimeout`;
    const order = await ctx.prisma.order.findUniqueOrThrow({
      where: { orderNumber: data.order.orderNumber },
    });
    const before = await stock();

    // Another transaction holds the order row for 7 s. The delivery's order update must wait, time out
    // after lock_timeout (5 s), and roll back everything it wrote before that point.
    // Diagnostics (test-side only): PIDs, the waiter's pg_stat_activity state, and the lock owner check.
    const diag: Record<string, unknown> = {
      run: RUN,
      eventId,
      orderNumber: data.order.orderNumber,
    };
    const taken = deferred();
    // Released early only when the test fails, so a failed run does not keep the row lock for the full
    // timer. On a normal run the holder commits on its own 7 s timer, as before.
    const release = deferred();
    let holderPid = -1;
    const holder = settle(
      ctx.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${order.id}::uuid FOR UPDATE`;
          const [h] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid()::int AS pid`;
          holderPid = h?.pid ?? -1;
          diag.holderPid = holderPid;
          diag.holderLockTimeout = (
            await tx.$queryRaw<{ s: string }[]>`SELECT current_setting('lock_timeout') AS s`
          )[0]?.s;
          taken.resolve();
          await Promise.race([sleep(7000), release.promise]);
        },
        { timeout: 20_000 },
      ),
    );
    // Everything started below is collected here, so the finally block can await each one on every path.
    const pending: Promise<PromiseSettledResult<unknown>>[] = [holder];
    let failure: { error: unknown } | undefined;
    let stage = "holder";

    try {
      // Continue once the holder has the row lock. If it fails before taking the lock, fail the test.
      await Promise.race([taken.promise, holder.then(unwrapSettled)]);

      // Wrap the webhook's transaction body. It records the webhook backend PID, the lock_timeout read
      // back on that connection, and any thrown error, then runs the original with the same arguments.
      const payments = ctx.app.get<PaymentsInternals>(PaymentsService);
      const originalProcess = payments.processEventIn;
      vi.spyOn(payments, "processEventIn").mockImplementation(async (...args: unknown[]) => {
        const tx = args[0] as Prisma.TransactionClient;
        const [w] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid()::int AS pid`;
        diag.webhookPid = w?.pid;
        try {
          return await originalProcess.apply(payments, [
            observeWebhookTransaction(tx, diag),
            ...args.slice(1),
          ]);
        } catch (error) {
          diag.webhookTxError = serializeError(error);
          diag.webhookTxErrorIsLockTimeout = isLockTimeout(error);
          throw error;
        }
      });

      const started = Date.now();
      diag.deliveryStartedAt = new Date(started).toISOString();
      stage = "delivery";
      const delivery = settle(
        deliver(eventId, capturedEvent(paymentId, orderId, data.payment.amount)),
      );
      pending.push(delivery);
      const watch = settle(watchForWaiter(diag, () => holderPid));
      pending.push(watch);
      const res = unwrapSettled(await delivery);
      const elapsed = Date.now() - started;
      diag.httpStatus = res.status;
      diag.responseBody = res.body;
      diag.elapsedMs = elapsed;

      stage = "watch";
      unwrapSettled(await watch);
      stage = "holder-commit";
      unwrapSettled(await holder);

      stage = "assertions";
      // The body and timing are part of the message, so an unexpected response shows its cause.
      expect(res.status, `elapsed ${elapsed} ms, body ${JSON.stringify(res.body)}`).toBe(409);
      expect((res.body as { error: { message: string } }).error.message).toBe(
        "Webhook event is still being processed",
      );
      // Rollback: the event claim was written before the lock wait, and it must be gone.
      expect(await eventRow(eventId)).toBeNull();
      const payment = await paymentFor(orderId);
      expect(payment.providerPaymentId).toBeNull();
      expect(payment.status).not.toBe("CAPTURED");
      expect(await stock()).toEqual(before);
    } catch (error) {
      failure = { error };
      diag.failureStage = stage;
      diag.failure = serializeError(error);
    } finally {
      // Runs on every path. A failure releases the holder now and waits for every started promise.
      // Cleanup results are recorded, and never thrown in place of the original failure.
      if (failure) release.resolve();
      const results = await Promise.all(pending);
      const cleanupErrors = results.flatMap((result) =>
        result.status === "rejected" ? [serializeError(result.reason)] : [],
      );
      if (cleanupErrors.length > 0) diag.cleanupErrors = cleanupErrors;
    }

    if (failure) {
      let location: string;
      try {
        location = `Diagnostics written to ${writeDiagnostics("lock-timeout", diag)}`;
      } catch (writeError) {
        location = `Diagnostics could not be written: ${redact(String(writeError))}`;
      }
      throw new Error(location, { cause: failure.error });
    }
  }, 30_000);

  /** Polls pg_stat_activity until the webhook's UPDATE on "Order" is waiting, then checks the lock owner. */
  async function watchForWaiter(
    diag: Record<string, unknown>,
    holder: () => number,
  ): Promise<void> {
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      const rows = await ctx.prisma.$queryRaw<PgActivity[]>`
        SELECT pid::int AS pid, state, wait_event_type, wait_event, query
        FROM pg_stat_activity
        WHERE datname = current_database() AND pid <> pg_backend_pid()
          AND wait_event_type = 'Lock' AND query LIKE 'UPDATE "public"."Order"%'`;
      const [waiter] = rows;
      if (waiter) {
        diag.waiterSeenAfterDeliveryStartMs =
          Date.now() - Date.parse(diag.deliveryStartedAt as string);
        diag.waiterActivity = rows;
        const [b] = await ctx.prisma.$queryRaw<{ blockers: number[] }[]>`
          SELECT pg_blocking_pids(${waiter.pid}::int) AS blockers`;
        diag.blockersOfWaiter = b?.blockers ?? [];
        diag.holderOwnsWaitedLock = (b?.blockers ?? []).includes(holder());
        // Every lock held by the holder and every lock the waiter is still waiting for. This separates
        // the expected row-lock wait (transactionid / tuple) from any other lock type.
        diag.locksWhileWaiting = await ctx.prisma.$queryRaw<PgLock[]>`
          SELECT pid::int AS pid, locktype, mode, granted, relation::regclass::text AS relation,
                 transactionid::text AS "transactionid"
          FROM pg_locks WHERE pid IN (${waiter.pid}::int, ${holder()}::int)`;
        return;
      }
      await sleep(50);
    }
    diag.waiterSeen = false;
  }

  it("recognises SQLSTATE 55P03 from a real lock timeout, and no other database error", async () => {
    const data = await placePending(`key-${RUN}-sqlstate`);
    const paymentRow = await paymentFor(data.payment.razorpayOrderId);

    const taken = deferred();
    const holder = ctx.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${paymentRow.id}::uuid FOR UPDATE`;
        taken.resolve();
        await sleep(2000);
      },
      { timeout: 20_000 },
    );
    await taken.promise;
    let timeoutError: unknown;
    try {
      await ctx.prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '200ms'");
        await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${paymentRow.id}::uuid FOR UPDATE`;
      });
    } catch (error) {
      timeoutError = error;
    }
    await holder;
    expect(isLockTimeout(timeoutError)).toBe(true);

    let otherError: unknown;
    try {
      await ctx.prisma.$queryRawUnsafe("SELECT * FROM p3_table_that_does_not_exist");
    } catch (error) {
      otherError = error;
    }
    expect(isLockTimeout(otherError)).toBe(false);
  }, 30_000);

  // ---------- 4. handler failure rolls back everything ----------

  it("rolls back every write when the audit write fails, and a retry after the fault is removed succeeds once", async () => {
    const data = await placePending(`key-${RUN}-auditfail`);
    const orderId = data.payment.razorpayOrderId;
    const paymentId = `pay_p3audit${RUN}`;
    const eventId = `p3-${RUN}-auditfail`;
    const before = await stock();

    // Mismatched capture: it writes the payment, then one audit row. Failing that audit write must
    // roll back the payment and the event claim.
    await auditFailure(paymentId, "23514");
    const failed = await deliver(
      eventId,
      capturedEvent(paymentId, orderId, data.payment.amount - 100),
    );
    expect(failed.status).toBe(500);
    expect((failed.body as { error: { code: string } }).error.code).toBe("INTERNAL_ERROR");

    expect(await eventRow(eventId)).toBeNull();
    const payment = await paymentFor(orderId);
    expect(payment.providerPaymentId).toBeNull();
    expect(payment.status).not.toBe("CAPTURED");
    expect(await auditCount("payment.amount_mismatch", payment.id)).toBe(0);
    expect(await stock()).toEqual(before);

    // Remove the fault and redeliver: the event is processed once.
    await ctx.prisma.$executeRawUnsafe(
      `DROP TRIGGER IF EXISTS p3_audit_fail_${RUN}_trg ON "AuditLog"`,
    );
    const retry = await deliver(
      eventId,
      capturedEvent(paymentId, orderId, data.payment.amount - 100),
    );
    expect(retry.status).toBe(200);
    expect(webhookData(retry)).toEqual({ received: true, duplicate: false });
    expect(await auditCount("payment.amount_mismatch", (await paymentFor(orderId)).id)).toBe(1);
  });

  it("returns 500, not 409, for a non-lock database error", async () => {
    const data = await placePending(`key-${RUN}-nonlock`);
    const orderId = data.payment.razorpayOrderId;
    const paymentId = `pay_p3nonlock${RUN}`;
    const eventId = `p3-${RUN}-nonlock`;

    // check_violation (23514) is a database error that is not a lock timeout.
    await auditFailure(paymentId, "23514");
    const res = await deliver(
      eventId,
      capturedEvent(paymentId, orderId, data.payment.amount - 100),
    );
    expect(res.status).toBe(500);
    expect(res.status).not.toBe(409);
    expect(await eventRow(eventId)).toBeNull();
  });

  it("rolls back payment, order, inventory, product, audit and event when the final processedAt update fails, and never calls Shiprocket", async () => {
    const data = await placePending(`key-${RUN}-lastfail`);
    const orderId = data.payment.razorpayOrderId;
    const paymentId = `pay_p3last${RUN}`;
    const eventId = `p3-${RUN}-lastfail`;
    const before = await stock();
    const orderBefore = await ctx.prisma.order.findUniqueOrThrow({
      where: { orderNumber: data.order.orderNumber },
    });
    const shipments = ctx.app.get(ShipmentsService);
    const bookSpy = vi.spyOn(shipments, "bookPaidOrder");

    // Every business write happens before this final update. The update itself is made to fail.
    await finalUpdateFailure(eventId);
    const res = await deliver(eventId, capturedEvent(paymentId, orderId, data.payment.amount));
    expect(res.status).toBe(500);

    const payment = await paymentFor(orderId);
    expect(payment.providerPaymentId).toBeNull();
    expect(payment.status).toBe("CREATED");
    const orderAfter = await ctx.prisma.order.findUniqueOrThrow({
      where: { orderNumber: data.order.orderNumber },
    });
    expect(orderAfter.status).toBe(orderBefore.status);
    expect(orderAfter.paidAt).toBeNull();
    expect(await stock()).toEqual(before);
    expect(await ctx.prisma.auditLog.count({ where: { entityId: payment.id } })).toBe(0);
    expect(await eventRow(eventId)).toBeNull();
    expect(bookSpy).not.toHaveBeenCalled();
  });

  // ---------- 5. process termination ----------

  it("recovers when the database session dies mid-processing, and a redelivery processes the event once", async () => {
    const data = await placePending(`key-${RUN}-kill`);
    const orderId = data.payment.razorpayOrderId;
    const paymentId = `pay_p3kill${RUN}`;
    const eventId = `p3-${RUN}-kill`;

    // Hold the transaction open at its final update so it can be killed mid-processing.
    await finalUpdateSlowdown(eventId, 3000);
    const inFlight = deliver(eventId, capturedEvent(paymentId, orderId, data.payment.amount));
    await sleep(800);
    await ctx.prisma.$queryRawUnsafe(`
      SELECT pg_terminate_backend(pid) FROM pg_stat_activity
      WHERE datname = current_database() AND pid <> pg_backend_pid()
        AND state = 'active' AND query ILIKE 'UPDATE%WebhookEvent%'`);
    const killed = await inFlight;
    expect(killed.status).toBe(500);

    expect(await eventRow(eventId)).toBeNull();
    expect((await paymentFor(orderId)).providerPaymentId).toBeNull();

    await ctx.prisma.$executeRawUnsafe(
      `DROP TRIGGER IF EXISTS p3_slow_${RUN}_trg ON "WebhookEvent"`,
    );
    const redelivery = await deliver(
      eventId,
      capturedEvent(paymentId, orderId, data.payment.amount),
    );
    expect(redelivery.status).toBe(200);
    expect(webhookData(redelivery)).toEqual({ received: true, duplicate: false });
    expect((await eventRow(eventId))?.processedAt).not.toBeNull();
    expect((await paymentFor(orderId)).providerPaymentId).toBe(paymentId);
  }, 30_000);

  // ---------- 6. captured status validation ----------

  it.each([
    ["missing", { status: undefined }],
    ["malformed", { status: 42 }],
    ["unexpected", { status: "authorized" }],
  ])("returns 503 and records nothing for a %s payment status", async (_label, overrides) => {
    const data = await placePending(`key-${RUN}-status-${_label}`);
    const orderId = data.payment.razorpayOrderId;
    const paymentId = `pay_p3status${_label}${RUN}`;
    const eventId = `p3-${RUN}-status-${_label}`;

    const res = await deliver(
      eventId,
      capturedEvent(paymentId, orderId, data.payment.amount, overrides),
    );
    expect(res.status).toBe(503);
    expect(await eventRow(eventId)).toBeNull();
    const payment = await paymentFor(orderId);
    expect(payment.providerPaymentId).toBeNull();
    expect(payment.status).toBe("CREATED");
  });

  // ---------- 7. second capture audit, mismatch then correct, expiry ----------

  it("flags a second correct capture with both payment statuses, keeps the first payment, and leaves the order for expiry", async () => {
    const data = await placePending(`key-${RUN}-second`);
    const orderId = data.payment.razorpayOrderId;
    const firstId = `pay_p3s1${RUN}`;
    const secondId = `pay_p3s2${RUN}`;
    const before = await stock();

    // Mismatch first: recorded against the order, not paid.
    await deliver(
      `p3-${RUN}-second-1`,
      capturedEvent(firstId, orderId, data.payment.amount - 100),
    ).then((res) => {
      expect(res.status).toBe(200);
    });
    const afterMismatch = await paymentFor(orderId);
    expect(afterMismatch.providerPaymentId).toBe(firstId);

    // Then the correct amount, from a different payment.
    const second = await deliver(
      `p3-${RUN}-second-2`,
      capturedEvent(secondId, orderId, data.payment.amount),
    );
    expect(second.status).toBe(200);
    expect(webhookData(second)).toEqual({ received: true, duplicate: false });

    const payment = await paymentFor(orderId);
    expect(payment.providerPaymentId).toBe(firstId);
    expect(payment.status).toBe("CAPTURED");
    const order = await ctx.prisma.order.findUniqueOrThrow({
      where: { orderNumber: data.order.orderNumber },
    });
    expect(order.status).toBe("PENDING_PAYMENT");
    expect(await stock()).toEqual(before);

    const flagged = await ctx.prisma.auditLog.findFirstOrThrow({
      where: { action: "payment.second_capture_flagged", entityId: payment.id },
    });
    expect(flagged.changes).toMatchObject({
      capturedPaymentId: secondId,
      recordedPaymentId: firstId,
      capturedPaymentStatus: "captured",
      recordedPaymentStatus: "CAPTURED",
      capturedAmountPaise: data.payment.amount,
      expectedAmountPaise: data.payment.amount,
      expectedCurrency: "INR",
      orderStatus: "PENDING_PAYMENT",
    });
  });

  it("cancels the pending order on expiry, and keeps both captured payments on record for manual reconciliation", async () => {
    const data = await placePending(`key-${RUN}-expire`);
    const orderId = data.payment.razorpayOrderId;
    const firstId = `pay_p3e1${RUN}`;
    const secondId = `pay_p3e2${RUN}`;

    await deliver(
      `p3-${RUN}-expire-1`,
      capturedEvent(firstId, orderId, data.payment.amount - 100),
    ).then((res) => {
      expect(res.status).toBe(200);
    });
    await deliver(`p3-${RUN}-expire-2`, capturedEvent(secondId, orderId, data.payment.amount)).then(
      (res) => {
        expect(res.status).toBe(200);
      },
    );

    await ctx.prisma.order.update({
      where: { orderNumber: data.order.orderNumber },
      data: { reservationExpiresAt: new Date(Date.now() - 60_000) },
    });
    await ctx.app.get(OrderExpiryService).sweep();

    const order = await ctx.prisma.order.findUniqueOrThrow({
      where: { orderNumber: data.order.orderNumber },
    });
    expect(order.status).toBe("CANCELLED");
    const payment = await paymentFor(orderId);
    expect(payment.providerPaymentId).toBe(firstId);
    expect(payment.status).toBe("CAPTURED");
    expect(await auditCount("payment.second_capture_flagged", payment.id)).toBe(1);
  });

  // ---------- 8. Shiprocket: after commit only, and failures do not undo payment ----------

  it("books the courier only after the payment and event have committed", async () => {
    const data = await placePending(`key-${RUN}-ship-order`);
    const orderId = data.payment.razorpayOrderId;
    const paymentId = `pay_p3ship${RUN}`;
    const eventId = `p3-${RUN}-ship-order`;

    const shipments = ctx.app.get(ShipmentsService);
    let committedAtBooking: boolean | null = null;
    const bookSpy = vi.spyOn(shipments, "bookPaidOrder").mockImplementation(async () => {
      // At the moment booking starts, the event must already be committed as processed.
      const row = await eventRow(eventId);
      committedAtBooking = row?.processedAt != null;
    });

    const res = await deliver(eventId, capturedEvent(paymentId, orderId, data.payment.amount));
    expect(res.status).toBe(200);
    expect(bookSpy).toHaveBeenCalledTimes(1);
    expect(committedAtBooking).toBe(true);
    expect((await paymentFor(orderId)).providerPaymentId).toBe(paymentId);
  });

  it("keeps the payment and the event completed when courier booking fails after commit", async () => {
    const data = await placePending(`key-${RUN}-ship-fail`);
    const orderId = data.payment.razorpayOrderId;
    const paymentId = `pay_p3shipfail${RUN}`;
    const eventId = `p3-${RUN}-ship-fail`;

    const shipments = ctx.app.get(ShipmentsService);
    vi.spyOn(shipments, "bookPaidOrder").mockRejectedValueOnce(new Error("courier unavailable"));

    const res = await deliver(eventId, capturedEvent(paymentId, orderId, data.payment.amount));
    expect(res.status).toBe(200);
    expect(webhookData(res)).toEqual({ received: true, duplicate: false });
    const payment = await paymentFor(orderId);
    expect(payment.providerPaymentId).toBe(paymentId);
    expect(payment.status).toBe("CAPTURED");
    expect((await eventRow(eventId))?.processedAt).not.toBeNull();
    const order = await ctx.prisma.order.findUniqueOrThrow({
      where: { orderNumber: data.order.orderNumber },
    });
    expect(order.status).toBe("PAID");
  });
});
