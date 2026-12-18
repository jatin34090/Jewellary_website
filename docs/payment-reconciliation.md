# Payment reconciliation

This procedure covers payments that do not match the order they were charged against, webhook events
that were recorded before the transactional webhook change, and the limits of the current payment and
shipment handling. Read it before changing any order, payment, refund or webhook record.

> **Warning:** A payment recorded with an amount or currency mismatch, or flagged as a second capture,
> is **not** automatically reconciled. The application records these cases for review. It never marks
> an order paid because of them, never replaces a recorded payment, and never issues a refund on its
> own. A person must check the Razorpay dashboard and record the outcome in the reconciliation log.

## Owner

- **Owner of unresolved cases:** the person holding the `ADMIN` role responsible for payments and finance
  operations. Record their name in the reconciliation log, not in this document.
- A case with no named owner stays open. Nobody closes it on the application's behalf.

## What the application records

| Audit action                     | Written when                                                                                  | Effect on the order and payments                                                                                 |
| -------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `payment.amount_mismatch`        | A capture's amount or currency does not match the order total, and no payment is recorded yet | The capture is recorded on the payment as `CAPTURED`, with a note. The order stays `PENDING_PAYMENT`.            |
| `payment.second_capture_flagged` | A different payment is captured for an order that already has a payment recorded              | The original payment and the order are unchanged. The second payment exists only in this entry.                  |
| `payment.captured_after_close`   | A capture arrives after the order was cancelled by the reservation expiry                     | The capture is recorded against the cancelled order, so a refund can be issued against it. Stock is not touched. |

`payment.amount_mismatch` and `payment.second_capture_flagged` are written once per captured payment
ID. A repeated delivery of the same event, or a new event for the same payment, writes nothing new.

The `changes` column holds the fields needed for reconciliation. Amounts are in paise; divide by 100
for rupees.

| Field                                        | In                       | Meaning                                              |
| -------------------------------------------- | ------------------------ | ---------------------------------------------------- |
| `orderNumber`, `orderStatus`                 | all                      | Order at the time of the entry                       |
| `capturedPaymentId`                          | all                      | The Razorpay payment ID that was captured            |
| `capturedAmountPaise`, `capturedCurrency`    | all                      | What Razorpay reported                               |
| `capturedPaymentStatus`                      | `second_capture_flagged` | Razorpay status of the captured payment (`captured`) |
| `expectedAmountPaise`, `expectedCurrency`    | all                      | The order total and currency we charged for          |
| `recordedPaymentId`, `recordedPaymentStatus` | `second_capture_flagged` | The payment already on the order, and its status     |

## Step 1: Find the captured payment in the Razorpay dashboard

1. Open the Razorpay dashboard for the account the payment was taken in, and go to **Payments**.
2. Search by `capturedPaymentId` from the audit entry. Use the payment ID, not the order ID.
3. Confirm the status is **Captured**. Note the amount, currency and method shown.
4. If the payment is not found, stop. Record it as unresolved and escalate. Do not guess.

## Step 2: Compare captured and expected amounts

Compare Razorpay's amount with `expectedAmountPaise`:

- **Captured amount higher than expected:** an overpayment (Step 4a).
- **Captured amount lower than expected:** an underpayment (Step 4b).
- **Currency is not INR:** a mismatch regardless of amount. Do not convert it.
- **Amount equal and currency INR, but the entry is `payment.second_capture_flagged`:** a second charge
  on the same order (Step 4c, or Step 4d if the first capture was a mismatch).

## Step 3: Record the case in the reconciliation log

One line per case, with:

- date and reviewer name
- order number and order ID
- recorded payment ID (`providerPaymentId` on the payment) and the captured payment ID
- captured and expected amounts, and currency of each
- the audit action that flagged it
- the discrepancy in one sentence

## Step 4: Handle the case

### 4a. Overpayment

The customer paid more than the order total.

1. Decide with the owner whether to refund the excess or hold it.
2. If refunding, issue the refund for the excess only, in the Razorpay dashboard.
3. Record the Razorpay refund ID as the refund reference in the log.
4. Do not change the order total or status to match the overpayment.

### 4b. Underpayment

The customer paid less than the order total.

1. Do not mark the order paid. It stays in its current status.
2. Contact the customer to agree whether they will pay the difference, or the order will be cancelled.
3. If cancelling and returning the partial payment, refund it in the Razorpay dashboard and record the
   refund ID.
4. Record the outcome in the log.

### 4c. Second correct-amount capture on a paid order

The customer was charged twice for an order that was already paid.

1. Confirm both payments in the Razorpay dashboard.
2. Refund the second payment (`capturedPaymentId`) in full in the Razorpay dashboard, unless the owner
   decides otherwise.
3. Record the Razorpay refund ID in the log.
4. Do not change the first payment or the order.

### 4d. Mismatch followed by a correct second capture (order still pending)

This is the most important case. The first capture was recorded with an amount or currency mismatch, so
the order was never marked paid. The customer then paid the correct amount with a second payment. The
application flags the second payment and keeps the order pending, so **both captured payments are on
record and neither has been applied to the order**.

What the application does, and does not do:

- Keeps the first payment (`providerPaymentId`, status `CAPTURED`). It is never replaced.
- Writes one `payment.second_capture_flagged` entry for the second payment, with both payment statuses.
- Leaves the order `PENDING_PAYMENT`. The second payment is not applied, and no stock is sold.
- Does not refund either payment.
- When the reservation expires, the expiry sweep cancels the order and releases its stock. Payments with
  status `CAPTURED` are not changed by the sweep.

Manual reconciliation, with the owner's decision:

1. Confirm both payments in the Razorpay dashboard, and record the amount and currency of each.
2. Decide whether the order should be fulfilled. If yes, the owner must record the decision before the
   reservation expires, and the order must be handled outside the automated flow. Do not edit the order
   status directly without an approved change.
3. If the order is not fulfilled, refund both payments in full in the Razorpay dashboard, unless the owner
   decides otherwise. Record each Razorpay refund ID against the case.
4. Record the expiry outcome: the order number, its `CANCELLED` status and the time the sweep cancelled it.
5. Both captured payments need an outcome recorded. A case is not closed until both are accounted for.

Note on refunds: an application refund is limited to the order total for the recorded payment
(`refunds.service.ts`). A refund issued in the Razorpay dashboard for the second payment is **not** an
application refund, and the application cannot record it through its refund flow.

## Step 5: Record refunds

- Refunds made in the Razorpay dashboard for overpayments, underpayments or flagged second captures are not
  reflected in the application automatically. Keep the Razorpay refund ID in the reconciliation log so the
  two systems can be matched later.
- Do not use the application's refund flow to force a refund the refund rules do not allow.

### Known limitation: refund summary

The refund summary counts payments with status `AUTHORIZED` or `CAPTURED` as paid, whatever the order
status (`refunds.service.ts`). A recorded mismatch or second capture on a pending or cancelled order
therefore appears in the refundable totals. An operator must not refund from that figure without
checking the reconciliation log first. Changing the summary is a separate decision and is **not** part of
this release.

## Step 6: Close the case

A case is closed only when all of these are true:

- every captured payment involved is confirmed in the Razorpay dashboard
- the discrepancy is recorded in the log
- every refund made has its Razorpay refund ID recorded
- the owner has signed off the outcome in the log

A 200 response from the webhook does not close a case. It means the application has stored the event,
not that the money has been reconciled.

## Webhook responses (for operators reading logs)

| Response                           | Meaning                                                                                                                                                       | Action                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 200 `duplicate: false`             | Event processed and committed                                                                                                                                 | None                                                                  |
| 200 `duplicate: true`              | Event already completed                                                                                                                                       | None                                                                  |
| 409 "still being processed"        | Another delivery of this event is in progress (advisory lock), or a row-lock wait ended with SQLSTATE `55P03`. Nothing was recorded. See "Lock timeout" below | Razorpay retries. Nothing to do.                                      |
| 409 "awaiting operator resolution" | A legacy event row exists without completion (see below)                                                                                                      | Follow the legacy procedure                                           |
| 503                                | The captured event's status was missing or not `captured`. Nothing was recorded                                                                               | Check the event in the Razorpay dashboard. Investigate if it repeats. |
| 500                                | Any other failure. Everything was rolled back                                                                                                                 | Razorpay retries. Investigate if it repeats.                          |

## Legacy webhook events (rows without `processedAt`)

Before the transactional webhook change, an event row was created first and marked processed last, in
separate steps. A crash, or a failed cleanup, could leave a row with `processedAt` null. The new code
never creates such a row. It returns 409 for one, and **never reclaims or deletes one automatically**: an
older process could still be working on it.

Legacy rows are reconciled manually, with explicit approval for each change. No automatic cleanup is
authorised.

### Step L1: Stop the old instances

1. Route webhook traffic to the new build only, so no old-code delivery starts.
2. Stop the old process gracefully and confirm it has **exited**. A timer is not proof. Process exit closes
   its database connections, and Postgres rolls back any transaction it still held.
3. Confirm no session from the old application remains: check `pg_stat_activity` for the old application
   name or database role, and confirm none is active or idle in a transaction.
4. If the old instances cannot be stopped, or more than one instance is behind a load balancer, stop and
   escalate. Do not reconcile legacy rows while an old instance may still run.

### Step L2: Inspect the rows (read-only)

Run read-only queries only. Example:

```sql
SELECT "id", "eventId", "eventType", "createdAt"
FROM "WebhookEvent"
WHERE "processedAt" IS NULL
ORDER BY "createdAt";
```

For each row, take the payment and order IDs from `payload` (`payload->'payload'->'payment'->'entity'`).
Then compare with the payment and audit records:

- the payment's `providerPaymentId` and `status`
- the order's `status`
- any `payment.amount_mismatch`, `payment.second_capture_flagged` or `payment.captured_after_close` entries
  for the payment ID

### Step L3: Classify each row

| Category                                        | How to recognise it                                                                                        | Meaning                                                     |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| **A. Effects committed**                        | The payment shows the captured payment ID, or the order is `PAID`, or the expected audit entry exists      | The effect was applied, but the completion step did not run |
| **B. Failed before effects**                    | No payment change for this payment ID, and no audit entry                                                  | Nothing was applied. Redelivery is the correct recovery     |
| **C. Payment recorded, side effect incomplete** | The payment shows the ID, but the expected audit entry is missing, or the order is `PAID` with no shipment | Part of the effect is missing                               |

### Step L4: Reconcile each category (each change separately approved)

- **A.** Do not replay the event. An approved update sets `processedAt` for that row, so the event is
  recognised as complete. The payment and order are not touched.
- **B.** An approved delete of that single row lets Razorpay's redelivery process the event fresh. Confirm
  no effect exists first, so the redelivery cannot apply anything twice.
- **C.** Do not re-run the capture path: the payment is already recorded, and replaying it would duplicate
  the application. Write the missing audit entry, or make the shipment visible to the sweep, with approval
  and a recorded reason. Then mark the row as in A, if approved.

Record every statement, its row count before and after, and who approved it. Run each statement once.
Nothing in this section is authorised until the owner approves it in writing.

### Step L5: Retire the legacy handling

Once no unresolved row remains, the 409 "awaiting operator resolution" branch can be removed in a later
change. Do not remove it earlier.

## Shipment reliability: separate go-live blocker

Courier booking runs after the payment commits, and it is retried by the background sweep. **Shipment
booking is not fully production-safe.** These issues remain outstanding and must be resolved, or formally
accepted by the owner, before go-live:

1. **No reliable claim before booking.** `bookPaidOrder` checks for an existing shipment and then creates
   one. Two overlapping runs (two instances, or a booking and a sweep) can both see no shipment and both
   book the order with Shiprocket.
2. **Possible duplicate courier booking.** If Shiprocket accepts an order but the response is not saved
   (for example, a crash at that moment), the next attempt creates a second courier order.
3. **Silent stop after five failures.** After five failed attempts (`MAX_BOOKING_ATTEMPTS`), the sweep stops
   retrying. The error is stored, but nothing alerts anyone, so a paid order can remain unshipped.
4. **Sweep depends on the expiry sweep.** The shipment sweep runs after the expiry sweep in the same
   `try` block. If the expiry step throws on every run, booking never runs.
5. **Production must have Shiprocket configured.** Without credentials the sweep returns early, and paid
   orders are never booked.

The fix for these is a separate phase. It may need a unique constraint on the shipment's order and
provider, which needs a migration and a duplicate check first. It is not part of the payment work in this
release.

## Concurrent deliveries

Razorpay may deliver one payment's webhook more than once, or deliver two events for one payment at the
same time. The application records one result per payment and never applies a payment twice.

Each delivery takes a transaction-level advisory lock on its event (`pg_try_advisory_xact_lock`, keyed on
the provider and event id). The lock is never waited for. A second delivery of an event that is still
being processed gets **409 at once** and does nothing. Razorpay retries it later. If the first delivery
commits, the retry returns 200 `duplicate: true`. If the first rolls back, the lock is released and the
retry processes the event itself. A process crash also releases the lock.

A legacy row without `processedAt` is still answered 409 and left untouched, as described above.

A 409 from a race is retried by Razorpay, and the retry sees the committed state. Do not treat a 409 in
the logs as a lost payment: check the audit entries and the payment record.

### Lock timeout: configured, not yet verified for every row-lock wait

Every webhook transaction runs `SET LOCAL lock_timeout = '5s'` before it does any other work. This is
configured in the application. The advisory lock above never waits, so it is unaffected by the timeout.

Row-lock waits, for example on the `Order` row, are expected to end after five seconds with a 409 and
SQLSTATE `55P03`. **That bound is not verified for every case.** In one full-suite run, a webhook waited
about seven seconds on an `Order` row held by another transaction, and then answered 200 instead of
timing out. The cause of that seven-second wait is **unexplained**. Until it is explained, do not rely on
the five-second bound for row-lock waits. If a webhook is slow, or a 200 arrives long after its
delivery started, record the delivery time and the event ID for the investigation.

Test-only diagnostics capture the evidence if this recurs. They are written to the operating system's
temporary folder, only when a test fails, and they record the webhook and holder process IDs, the lock
timeout read on the webhook's connection, and the waiting statement's lock state.

Measurement note: the diagnostics read `lock_timeout` back on the webhook's own connection. That read
runs after `SET LOCAL` and before the advisory lock is taken. It takes no table lock, but it is one extra
statement, so timings from a diagnostic run include a few milliseconds of overhead.

## Out of scope for this release

- The captured amount is stored only in the audit entry, not in a database field. A schema change for this
  is a separate task and needs its own approval.
- The refund summary counts mismatched and second captures as paid (see the known limitation above).
- Shipment reliability (above) is a separate go-live blocker.
- Legacy row reconciliation is an operational task, approved one step at a time.
