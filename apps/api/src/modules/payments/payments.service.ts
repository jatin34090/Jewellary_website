import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createHash } from "node:crypto";

import { Prisma, type AppPrismaClient } from "@jewellery/database";

import { INTEGRATIONS } from "../../config/config.module";
import type { Integrations } from "../../config/integrations";
import { toPaise } from "../../common/money";
import { PRISMA } from "../../prisma/prisma.module";
import { ShipmentsService } from "../shipping/shipments.service";
import { verifyCheckoutSignature, verifyWebhookSignature } from "./signatures";

export type CaptureOutcome = "paid" | "already_paid" | "order_closed";

/** The order total and currency a capture is checked against. */
interface ExpectedCharge {
  paise: number;
  currency: string;
}

/** Locks one payment row for the rest of the transaction, so competing deliveries serialise. */
async function lockPaymentRow(tx: Prisma.TransactionClient, paymentId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${paymentId}::uuid FOR UPDATE`;
}

/** Input for recording a captured payment against its order. */
type CaptureInput = {
  providerOrderId: string;
  providerPaymentId: string;
  paymentStatus: "AUTHORIZED" | "CAPTURED";
  method?: string | undefined;
};

/** What a webhook delivery did. "processed" and "duplicate" are the two success responses. */
export type WebhookOutcome = CaptureOutcome | "flagged" | "mismatch_recorded" | "ignored";

/** Result of processing one webhook event inside its transaction. */
interface WebhookProcessingResult {
  status: "processed" | "duplicate";
  /** Set when the payment was applied: the courier is booked for this Razorpay order after commit. */
  bookProviderOrderId?: string | undefined;
}

/**
 * Explicit interactive-transaction limits for webhook processing. The row-lock wait (bounded by
 * lock_timeout, 5 s) plus the work must fit inside `timeout`. Prisma's default is shorter than that,
 * so set it here.
 */
const WEBHOOK_TRANSACTION_OPTIONS = { maxWait: 5_000, timeout: 15_000 } as const;

/** PostgreSQL SQLSTATE for `lock_not_available`, raised when `lock_timeout` expires. */
const LOCK_NOT_AVAILABLE = "55P03";

/**
 * True only for a lock-timeout failure. Prisma (driver adapter) reports the PostgreSQL SQLSTATE in
 * `meta.driverAdapterError.cause.code`; the outer `code` is Prisma's own (P2010 for raw queries), so it
 * is not used for the match. Deadlocks, serialization failures and connection errors never match.
 */
export function isLockTimeout(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as {
    code?: unknown;
    meta?: {
      code?: unknown;
      driverAdapterError?: { cause?: { code?: unknown; originalCode?: unknown } };
    };
  };
  const cause = candidate.meta?.driverAdapterError?.cause;
  const sqlstates = [cause?.code, cause?.originalCode, candidate.meta?.code];
  return sqlstates.includes(LOCK_NOT_AVAILABLE);
}

/**
 * Deterministic signed 64-bit key for the per-event advisory lock. The namespace keeps it apart from
 * other uses of the same lock space. Equal inputs always give the same key, so concurrent deliveries
 * of one event contend for one lock.
 */
export function webhookLockKey(provider: string, eventId: string): bigint {
  return createHash("sha256")
    .update(`webhook-event:${provider}:${eventId}`)
    .digest()
    .readBigInt64BE(0);
}

/** Formats an amount in paise as rupees for notes and audit text, for example 1500 -> "15.00". */
function formatPaise(paise: number): string {
  return (paise / 100).toFixed(2);
}

interface RazorpayPaymentEntity {
  id: string;
  order_id: string;
  amount: number;
  status?: string;
  method?: string;
  currency?: string;
  error_description?: string | null;
}

interface RazorpayWebhookEvent {
  event: string;
  payload?: { payment?: { entity?: RazorpayPaymentEntity } };
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger("Payments");

  constructor(
    @Inject(PRISMA) private readonly prisma: AppPrismaClient,
    @Inject(INTEGRATIONS) private readonly integrations: Integrations,
    private readonly shipments: ShipmentsService,
  ) {}

  /** Checks the signature Razorpay Checkout returns to the browser. Only the server can trust it. */
  verifyCheckout(razorpayOrderId: string, razorpayPaymentId: string, signature: string): void {
    const secret = this.integrations.razorpay?.keySecret;
    if (!secret) {
      throw new ServiceUnavailableException("Online payments are not configured yet");
    }
    if (!verifyCheckoutSignature(secret, razorpayOrderId, razorpayPaymentId, signature)) {
      throw new BadRequestException("Payment verification failed");
    }
  }

  /**
   * Applies a captured payment to its order. Runs in one transaction, so it either moves the order
   * to PAID and turns the reserved stock into sales, or changes nothing. Calling it twice has no
   * further effect: the second call reports "already_paid".
   */
  async applyCapture(input: CaptureInput, tx?: Prisma.TransactionClient): Promise<CaptureOutcome> {
    if (tx) {
      // The caller owns the transaction and books the courier after its own commit.
      return this.applyCaptureIn(tx, input);
    }
    const outcome = await this.prisma.$transaction((client) => this.applyCaptureIn(client, input));
    if (outcome === "paid") await this.bookPaidAfterCommit(input.providerOrderId);
    return outcome;
  }

  private async applyCaptureIn(
    tx: Prisma.TransactionClient,
    input: CaptureInput,
  ): Promise<CaptureOutcome> {
    const payment = await tx.payment.findUnique({
      where: { providerOrderId: input.providerOrderId },
      include: { order: { include: { items: true } } },
    });
    if (!payment) throw new NotFoundException("Payment not found");

    const order = payment.order;
    if (payment.providerPaymentId && payment.providerPaymentId !== input.providerPaymentId) {
      throw new ConflictException("This order already has a different payment recorded");
    }

    if (order.status === "PAID") {
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: input.paymentStatus === "CAPTURED" ? "CAPTURED" : payment.status,
          method: input.method ?? null,
        },
      });
      return "already_paid";
    }
    if (order.status === "CANCELLED" && payment.providerPaymentId === null) {
      // The payment window expired and the stock was released before this capture arrived. The money
      // is real, so record it against the payment. Refunds need that record. The order stays cancelled,
      // and stock and coupon use are not touched.
      await this.recordLateCapture(tx, {
        paymentId: payment.id,
        orderNumber: order.orderNumber,
        amount: payment.amount.toFixed(2),
        providerPaymentId: input.providerPaymentId,
        paymentStatus: input.paymentStatus,
        method: input.method,
      });
      return "order_closed";
    }
    if (order.status !== "PENDING_PAYMENT") {
      return "order_closed";
    }

    // Guarded transition: only one caller can move PENDING_PAYMENT to PAID.
    const moved = await tx.order.updateMany({
      where: { id: order.id, status: "PENDING_PAYMENT" },
      data: { status: "PAID", paidAt: new Date(), reservationExpiresAt: null },
    });
    if (moved.count === 0) return "already_paid";

    // Reserved units become sold units. The guards catch any drift between reservation and sale.
    for (const item of order.items) {
      if (!item.variantId) {
        throw new ConflictException(
          `Stock records for ${item.name} need review before this order can be paid`,
        );
      }
      const sold = await tx.inventory.updateMany({
        where: {
          variantId: item.variantId,
          quantityOnHand: { gte: item.quantity },
          quantityReserved: { gte: item.quantity },
        },
        data: {
          quantityOnHand: { decrement: item.quantity },
          quantityReserved: { decrement: item.quantity },
        },
      });
      if (sold.count !== 1) {
        throw new ConflictException(
          `Stock records for ${item.name} need review before this order can be paid`,
        );
      }
      await tx.product.update({
        where: { id: item.productId },
        data: { salesCount: { increment: item.quantity } },
      });
    }

    await tx.payment.update({
      where: { id: payment.id },
      data: {
        providerPaymentId: input.providerPaymentId,
        status: input.paymentStatus,
        method: input.method ?? null,
        signatureVerifiedAt: new Date(),
      },
    });
    return "paid";
  }

  /**
   * Books the courier after the payment transaction has committed. A failure is logged and retried
   * by the background sweep. It never undoes or misreports the committed payment.
   */
  private async bookPaidAfterCommit(providerOrderId: string): Promise<void> {
    const orderId = await this.orderIdFor(providerOrderId);
    if (!orderId) return;
    await this.shipments.bookPaidOrder(orderId).catch((error: unknown) => {
      this.logger.error(`Courier booking failed after payment: ${String(error)}`);
    });
  }

  /**
   * Handles one Razorpay webhook delivery. The event is claimed, processed and marked complete in one
   * transaction, so a failure, a crash or a lock timeout rolls back everything, and Razorpay's retry
   * starts clean. "duplicate" is returned only for an event that has already completed.
   */
  async handleWebhook(
    rawBody: Buffer,
    signature: string | undefined,
    eventId: string | undefined,
  ): Promise<"processed" | "duplicate"> {
    const secret = this.integrations.razorpay?.webhookSecret;
    if (!secret) throw new ServiceUnavailableException("Webhooks are not configured");
    if (!signature || !verifyWebhookSignature(secret, rawBody, signature)) {
      throw new BadRequestException("Invalid webhook signature");
    }
    if (!eventId || eventId.length > 100) throw new BadRequestException("Missing event id");

    let event: RazorpayWebhookEvent;
    try {
      event = JSON.parse(rawBody.toString("utf8")) as RazorpayWebhookEvent;
    } catch {
      throw new BadRequestException("Malformed webhook body");
    }

    let result: WebhookProcessingResult;
    try {
      result = await this.prisma.$transaction(
        (tx) => this.processEventIn(tx, { event, eventId }),
        WEBHOOK_TRANSACTION_OPTIONS,
      );
    } catch (error) {
      if (isLockTimeout(error)) {
        this.logger.warn(`Webhook ${eventId} is still being processed by another delivery`);
        throw new ConflictException("Webhook event is still being processed");
      }
      throw error;
    }

    // The payment is committed. Courier booking runs now, outside the transaction, so a booking
    // failure cannot roll back or misreport the payment.
    if (result.bookProviderOrderId) await this.bookPaidAfterCommit(result.bookProviderOrderId);
    return result.status;
  }

  /**
   * Locks the event, claims it and applies it, all on `tx`. A concurrent delivery of the same event is
   * refused with 409 by the advisory lock, without waiting. Once the lock is held, a completed event
   * is found by `ON CONFLICT DO NOTHING` and answered "duplicate".
   */
  private async processEventIn(
    tx: Prisma.TransactionClient,
    input: { event: RazorpayWebhookEvent; eventId: string },
  ): Promise<WebhookProcessingResult> {
    const { event, eventId } = input;
    const eventType = event.event.slice(0, 100);
    const entity = event.payload?.payment?.entity;

    await tx.$executeRaw`SET LOCAL lock_timeout = '5s'`;

    // Non-blocking per-event lock, held until this transaction commits or rolls back. A concurrent
    // delivery of the same event gets "not acquired" at once and is answered 409, instead of waiting
    // on the claim row. The lock is taken on `tx`, so it is never a separate transaction.
    const [lock] = await tx.$queryRaw<{ acquired: boolean }[]>`
      SELECT pg_try_advisory_xact_lock(${webhookLockKey("razorpay", eventId)}::bigint) AS "acquired"`;
    if (lock?.acquired !== true) {
      this.logger.warn(`Webhook ${eventId} is already being processed by another delivery`);
      throw new ConflictException("Webhook event is still being processed");
    }

    const claimed = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO "WebhookEvent" ("id", "provider", "eventId", "eventType", "payload", "createdAt")
      VALUES (
        gen_random_uuid(),
        'razorpay',
        ${eventId},
        ${eventType},
        ${JSON.stringify(event)}::jsonb,
        now()
      )
      ON CONFLICT ("provider", "eventId") DO NOTHING
      RETURNING "id"`;

    if (claimed.length === 0) {
      const existing = await tx.webhookEvent.findUnique({
        where: { provider_eventId: { provider: "razorpay", eventId } },
        select: { id: true, processedAt: true, createdAt: true },
      });
      if (existing?.processedAt) return { status: "duplicate" };
      // A row without processedAt cannot come from this code, which commits the row and its completion
      // together. It is a legacy row from before this change. Do not reclaim it automatically: an old
      // process may still be working on it. The operator reconciles it (see the reconciliation document).
      this.logger.error(
        `Webhook ${eventId} (${eventType}) has an unresolved legacy record: row ${existing?.id ?? "missing"}, ` +
          `created ${existing?.createdAt.toISOString() ?? "unknown"}, payment ${entity?.id ?? "none"}, ` +
          `order ${entity?.order_id ?? "none"}. Manual inspection required.`,
      );
      throw new ConflictException("Webhook event is awaiting operator resolution");
    }

    let outcome: WebhookOutcome | null = null;
    if (event.event === "payment.captured") {
      if (!entity) {
        throw new ServiceUnavailableException("Captured payment event has no payment entity");
      }
      outcome = await this.handleCaptured(tx, entity);
    } else if (event.event === "payment.failed" && entity) {
      await this.handleFailed(tx, entity);
    }

    await tx.webhookEvent.update({
      where: { id: claimed[0]?.id ?? "" },
      data: { processedAt: new Date() },
    });

    return {
      status: "processed",
      bookProviderOrderId: outcome === "paid" && entity ? entity.order_id : undefined,
    };
  }

  /**
   * Applies one captured payment inside the webhook transaction, and reports what happened so the
   * caller can book the courier only after commit. Every write uses `tx`.
   */
  private async handleCaptured(
    tx: Prisma.TransactionClient,
    entity: RazorpayPaymentEntity,
  ): Promise<WebhookOutcome> {
    // Razorpay always reports a captured status on payment.captured. A missing or unexpected status
    // means the delivery cannot be trusted, so it fails: nothing is recorded, and Razorpay retries.
    if (entity.status !== "captured") {
      throw new ServiceUnavailableException("Captured payment event has an unexpected status");
    }

    const payment = await tx.payment.findUnique({
      where: { providerOrderId: entity.order_id },
    });
    if (!payment) {
      this.logger.warn("Captured payment for an unknown order was ignored");
      return "ignored";
    }

    const expected: ExpectedCharge = { paise: toPaise(payment.amount), currency: payment.currency };

    // A different payment already recorded on this order: keep the original and flag this one for
    // review, whatever its amount. The row lock and re-read happen inside this transaction.
    if (await this.flagIfSecondCapture(tx, payment.id, entity, expected)) return "flagged";

    // Never mark an order paid for a different amount or currency than we charged for. A missing
    // currency counts as a mismatch: Razorpay always sends one, so its absence is not a valid capture.
    if (entity.amount !== expected.paise || entity.currency !== expected.currency) {
      await this.recordMismatchedCapture(tx, payment.id, entity, expected);
      return "mismatch_recorded";
    }

    return this.applyCapture(
      {
        providerOrderId: entity.order_id,
        providerPaymentId: entity.id,
        paymentStatus: "CAPTURED",
        method: entity.method,
      },
      tx,
    );
  }

  /**
   * Records a capture on a cancelled order: the payment reference, its status, and one audit entry.
   * Runs in the caller's transaction, so the record and the audit entry commit together.
   */
  private async recordLateCapture(
    tx: Prisma.TransactionClient,
    capture: {
      paymentId: string;
      orderNumber: string;
      amount: string;
      providerPaymentId: string;
      paymentStatus: "AUTHORIZED" | "CAPTURED";
      method: string | undefined;
    },
  ): Promise<void> {
    await tx.payment.update({
      where: { id: capture.paymentId },
      data: {
        providerPaymentId: capture.providerPaymentId,
        status: capture.paymentStatus,
        method: capture.method ?? null,
        signatureVerifiedAt: new Date(),
        failureReason: null,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: null,
        action: "payment.captured_after_close",
        entityType: "Payment",
        entityId: capture.paymentId,
        changes: {
          orderNumber: capture.orderNumber,
          providerPaymentId: capture.providerPaymentId,
          paymentStatus: capture.paymentStatus,
          amount: capture.amount,
          method: capture.method ?? null,
        },
      },
    });
    this.logger.warn(`Capture recorded on cancelled order ${capture.orderNumber}`);
  }

  /**
   * Flags a capture whose payment id differs from the one already recorded on the order. Takes the
   * payment row lock first, then re-reads it, so concurrent deliveries serialise. Returns true when
   * the capture was a second payment (flagged or already flagged). The order and the original
   * payment are never changed, and no refund is created. Runs in the caller's transaction.
   */
  private async flagIfSecondCapture(
    tx: Prisma.TransactionClient,
    paymentId: string,
    entity: RazorpayPaymentEntity,
    expected: ExpectedCharge,
  ): Promise<boolean> {
    await lockPaymentRow(tx, paymentId);
    const current = await tx.payment.findUnique({
      where: { id: paymentId },
      select: {
        providerPaymentId: true,
        status: true,
        order: { select: { orderNumber: true, status: true } },
      },
    });
    if (!current?.providerPaymentId || current.providerPaymentId === entity.id) return false;
    await this.flagSecondCapture(tx, paymentId, entity, expected, {
      recordedPaymentId: current.providerPaymentId,
      recordedPaymentStatus: current.status,
      orderNumber: current.order.orderNumber,
      orderStatus: current.order.status,
    });
    return true;
  }

  /**
   * Writes one `payment.second_capture_flagged` audit entry per captured payment id. Runs in the
   * caller's transaction, after the payment row lock, so the entry commits before the webhook is
   * acknowledged. A repeat delivery of the same payment writes nothing.
   */
  private async flagSecondCapture(
    tx: Prisma.TransactionClient,
    paymentId: string,
    entity: RazorpayPaymentEntity,
    expected: ExpectedCharge,
    recorded: {
      recordedPaymentId: string;
      recordedPaymentStatus: string;
      orderNumber: string;
      orderStatus: string;
    },
  ): Promise<void> {
    const alreadyFlagged = await tx.auditLog.findFirst({
      where: {
        action: "payment.second_capture_flagged",
        entityId: paymentId,
        changes: { path: ["capturedPaymentId"], equals: entity.id },
      },
      select: { id: true },
    });
    if (alreadyFlagged) return;

    await tx.auditLog.create({
      data: {
        actorId: null,
        action: "payment.second_capture_flagged",
        entityType: "Payment",
        entityId: paymentId,
        changes: {
          orderNumber: recorded.orderNumber,
          orderStatus: recorded.orderStatus,
          capturedPaymentId: entity.id,
          capturedAmountPaise: entity.amount,
          capturedCurrency: entity.currency ?? null,
          capturedPaymentStatus: entity.status ?? null,
          expectedAmountPaise: expected.paise,
          expectedCurrency: expected.currency,
          recordedPaymentId: recorded.recordedPaymentId,
          recordedPaymentStatus: recorded.recordedPaymentStatus,
        },
      },
    });
    this.logger.error(
      `Second captured payment on order ${recorded.orderNumber} flagged for review`,
    );
  }

  /**
   * Records a captured payment whose amount or currency does not match the order. The order is never
   * marked paid. Money was taken, so the capture is kept for manual reconciliation:
   * - No payment id recorded yet: record it as CAPTURED with a note, and audit it.
   * - The same payment id is already recorded: nothing to do (a repeat delivery).
   * - A different payment id is already recorded: keep the original, and flag this one for review.
   * The guarded update never overwrites a recorded payment id or downgrades a captured payment.
   * Runs in the caller's transaction.
   */
  private async recordMismatchedCapture(
    tx: Prisma.TransactionClient,
    paymentId: string,
    entity: RazorpayPaymentEntity,
    expected: ExpectedCharge,
  ): Promise<void> {
    const capturedCurrency = entity.currency ?? "(no currency)";
    const reason =
      `Captured ${formatPaise(entity.amount)} ${capturedCurrency} did not match ` +
      `the order total ${formatPaise(expected.paise)} ${expected.currency}`;

    await lockPaymentRow(tx, paymentId);
    const current = await tx.payment.findUnique({
      where: { id: paymentId },
      select: {
        providerPaymentId: true,
        status: true,
        order: { select: { orderNumber: true, status: true } },
      },
    });
    if (!current) return;
    if (current.providerPaymentId === entity.id) return;

    if (current.providerPaymentId !== null) {
      // Race: another payment was recorded after the pre-check. Flag it instead of overwriting.
      await this.flagSecondCapture(tx, paymentId, entity, expected, {
        recordedPaymentId: current.providerPaymentId,
        recordedPaymentStatus: current.status,
        orderNumber: current.order.orderNumber,
        orderStatus: current.order.status,
      });
      return;
    }

    const details = {
      orderNumber: current.order.orderNumber,
      orderStatus: current.order.status,
      capturedPaymentId: entity.id,
      capturedAmountPaise: entity.amount,
      capturedCurrency: entity.currency ?? null,
      expectedAmountPaise: expected.paise,
      expectedCurrency: expected.currency,
    };

    const moved = await tx.payment.updateMany({
      where: {
        id: paymentId,
        providerPaymentId: null,
        status: { notIn: ["CAPTURED", "REFUNDED"] },
      },
      data: {
        providerPaymentId: entity.id,
        status: "CAPTURED",
        method: entity.method ?? null,
        failureReason: reason.slice(0, 500),
      },
    });
    if (moved.count === 0) {
      // Another capture changed this payment while we were reading it. Failing here makes Razorpay
      // redeliver, and the next attempt sees the new state.
      throw new ConflictException("Payment changed while recording a mismatched capture");
    }

    await tx.auditLog.create({
      data: {
        actorId: null,
        action: "payment.amount_mismatch",
        entityType: "Payment",
        entityId: paymentId,
        changes: details,
      },
    });
    this.logger.error(
      `Amount or currency mismatch recorded for order ${current.order.orderNumber}`,
    );
  }

  private async handleFailed(
    tx: Prisma.TransactionClient,
    entity: RazorpayPaymentEntity,
  ): Promise<void> {
    await tx.payment.updateMany({
      where: { providerOrderId: entity.order_id, status: { in: ["CREATED", "AUTHORIZED"] } },
      data: {
        status: "FAILED",
        failureReason: (entity.error_description ?? "Payment failed").slice(0, 500),
      },
    });
  }

  private async orderIdFor(providerOrderId: string): Promise<string | null> {
    const payment = await this.prisma.payment.findUnique({
      where: { providerOrderId },
      select: { orderId: true },
    });
    return payment?.orderId ?? null;
  }
}
