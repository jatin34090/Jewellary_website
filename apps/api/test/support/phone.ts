let sequence = 0;

/**
 * A valid Indian mobile number (+91 9xxxxxxxxx) that is unique within a test run. The API requires a
 * phone on every registration and rejects duplicates, so each account gets its own.
 */
export function uniquePhone(): string {
  sequence += 1;
  const digits = ((Date.now() % 900_000) * 1000 + (sequence % 1000)) % 1_000_000_000;
  return `+919${digits.toString().padStart(9, "0")}`;
}
