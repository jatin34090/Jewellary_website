import { afterEach, describe, expect, it, vi } from "vitest";

import { RazorpayGateway } from "./razorpay.client";

/** Replaces the global fetch with one that answers the Razorpay payment lookup with `body`. */
function stubPaymentResponse(body: unknown, status = 200): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify(body), {
          status,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    ),
  );
}

const validBody = {
  id: "pay_123",
  order_id: "order_456",
  amount: 150000,
  currency: "INR",
  status: "captured",
  method: "upi",
};

describe("RazorpayGateway.fetchPayment", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps the currency from Razorpay's response alongside the amount and status", async () => {
    stubPaymentResponse(validBody);
    const gateway = new RazorpayGateway("key_id", "key_secret");

    const payment = await gateway.fetchPayment("pay_123");

    expect(payment).toEqual({
      id: "pay_123",
      orderId: "order_456",
      amount: 150000,
      currency: "INR",
      status: "captured",
      method: "upi",
    });
  });

  it("passes a non-INR currency through so the caller can reject it", async () => {
    stubPaymentResponse({ ...validBody, currency: "USD" });
    const gateway = new RazorpayGateway("key_id", "key_secret");

    const payment = await gateway.fetchPayment("pay_123");

    expect(payment.currency).toBe("USD");
  });

  it.each([
    ["a missing currency", { ...validBody, currency: undefined }],
    ["a non-string currency", { ...validBody, currency: 356 }],
    ["a lowercase currency", { ...validBody, currency: "inr" }],
    ["a currency that is not three letters", { ...validBody, currency: "RUPEE" }],
  ])("rejects %s with a 503 at the gateway boundary", async (_label, body) => {
    stubPaymentResponse(body);
    const gateway = new RazorpayGateway("key_id", "key_secret");

    await expect(gateway.fetchPayment("pay_123")).rejects.toMatchObject({ status: 503 });
  });

  it("rejects a failed lookup with a 503", async () => {
    stubPaymentResponse({ error: { description: "Not found" } }, 404);
    const gateway = new RazorpayGateway("key_id", "key_secret");

    await expect(gateway.fetchPayment("pay_123")).rejects.toMatchObject({ status: 503 });
  });
});
