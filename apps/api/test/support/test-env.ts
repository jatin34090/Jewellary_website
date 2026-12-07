import { existsSync, readFileSync } from "node:fs";
import * as path from "node:path";

/**
 * Test-only configuration. It lives in apps/api/.env.test, which is git-ignored, and it points at a
 * dedicated database. The development .env is never read by the E2E suites.
 */
export const TEST_ENV_FILE = path.resolve(__dirname, "../../.env.test");

/** Keys that connect the app to outside services. Tests never carry real credentials for them. */
const EXTERNAL_KEYS = [
  "RAZORPAY_KEY_ID",
  "RAZORPAY_KEY_SECRET",
  "RAZORPAY_WEBHOOK_SECRET",
  "SHIPROCKET_EMAIL",
  "SHIPROCKET_PASSWORD",
  "SHIPROCKET_PICKUP_LOCATION",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "CLOUDINARY_UPLOAD_FOLDER",
  // Cleared before the test value is applied, so a Redis URL from the shell never reaches a test.
  "REDIS_URL",
  // Per-suite settings. Cleared so one suite's service key or ceiling cannot leak into the next.
  "INTERNAL_SERVICE_KEY",
  "SERVICE_RATE_LIMIT_PER_MINUTE",
  "TRUST_PROXY_HOPS",
];

/**
 * The only Redis endpoints tests may use. Anything else, including the development Redis on
 * port 6380, is refused. Port 6382 is deliberately left closed: it lets tests check how the app
 * behaves when a configured Redis is unreachable, without touching any running service.
 */
const ALLOWED_TEST_REDIS: readonly { host: string; port: string; purpose: string }[] = [
  { host: "127.0.0.1", port: "6381", purpose: "isolated test Redis (docker-compose.test.yml)" },
  { host: "127.0.0.1", port: "6382", purpose: "closed port for unavailable-Redis tests" },
];

/**
 * Where the test configuration is read from. Normally apps/api/.env.test. The variable exists so a
 * run can use a copy without Redis (to check the unset case). The database guard still applies.
 */
export function testEnvFile(): string {
  return process.env["JEWELLERY_TEST_ENV_FILE"]?.trim() || TEST_ENV_FILE;
}

/** Reads KEY=VALUE pairs from the test file. Does not touch process.env. */
export function readTestEnv(file: string = testEnvFile()): Record<string, string> {
  if (!existsSync(file)) {
    throw new Error(
      "apps/api/.env.test is missing. Create it with a dedicated test database (see the README).",
    );
  }
  const values: Record<string, string> = {};
  for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    values[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
  }
  return values;
}

/**
 * Refuses any database whose name does not end in _test. The error names the database but never
 * the URL, because the URL carries the password.
 */
export function assertTestDatabaseUrl(url: string | undefined): void {
  if (!url) {
    throw new Error("Refusing to run E2E tests: DATABASE_URL is not set for tests");
  }
  let name: string;
  try {
    name = new URL(url).pathname.replace(/^\//, "");
  } catch {
    throw new Error("Refusing to run E2E tests: the test DATABASE_URL is not a valid URL");
  }
  if (!name.endsWith("_test")) {
    throw new Error(
      `Refusing to run E2E tests: database "${name}" does not end in _test. Use the dedicated test database.`,
    );
  }
}

/**
 * Refuses any Redis URL that is not an allowed test endpoint. Only the exact host, port, scheme and
 * a password are accepted. Unset or empty is fine: it means Redis is disabled. The error never
 * includes the URL, because it carries the password.
 */
export function assertTestRedisUrl(url: string | undefined): void {
  if (url === undefined || url.trim() === "") return;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Refusing to run tests: the test REDIS_URL is not a valid URL");
  }
  const allowed = ALLOWED_TEST_REDIS.find(
    (entry) => entry.host === parsed.hostname && entry.port === parsed.port,
  );
  if (
    !allowed ||
    parsed.protocol !== "redis:" ||
    parsed.password === "" ||
    parsed.username !== "" ||
    (parsed.pathname !== "" && parsed.pathname !== "/0")
  ) {
    throw new Error(
      "Refusing to run tests: REDIS_URL is not an allowed test Redis endpoint. Only the isolated test Redis on 127.0.0.1 may be used.",
    );
  }
}

/** Every key a test writes starts with this prefix, so cleanup can be limited to the current run. */
export function testRedisPrefix(runId: string): string {
  return `test:${runId}:`;
}

/**
 * Makes process.env describe the test database and nothing else. Values from .env.test replace
 * whatever the shell exported, external service keys are removed, and then the database name and
 * Redis endpoint are checked again on the effective values.
 */
export function applyTestEnv(overrides: Record<string, string> = {}): void {
  const values = { ...readTestEnv(), ...overrides };
  assertTestDatabaseUrl(values["DATABASE_URL"]);
  assertTestRedisUrl(values["REDIS_URL"]);
  for (const key of EXTERNAL_KEYS) {
    Reflect.deleteProperty(process.env, key);
  }
  Object.assign(process.env, values);
  assertTestDatabaseUrl(process.env["DATABASE_URL"]);
  assertTestRedisUrl(process.env["REDIS_URL"]);
}
