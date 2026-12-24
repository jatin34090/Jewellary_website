import { existsSync } from "node:fs";
import * as path from "node:path";

export interface Env {
  nodeEnv: "development" | "test" | "production";
  host: string;
  port: number;
  databaseUrl: string;
  corsOrigins: string[];
  jwtAccessSecret: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlDays: number;
  cookieSecure: boolean;
  swaggerEnabled: boolean;
  /** Number of reverse proxies that append to X-Forwarded-For. Required in production. */
  trustProxy: number;
  /** Redis connection string, or null when Redis is not configured. Never log this value. */
  redisUrl: string | null;
  /** Static key the storefront server sends to identify itself. Null when not configured. Never log it. */
  internalServiceKey: string | null;
  /** Ceiling for all requests from the storefront service identity, counted across every route. */
  serviceRateLimitPerMinute: number;
  /** Development only: multiplies every rate limit. Always 1 in production. */
  devRateLimitMultiplier: number;
}

const NODE_ENVS = ["development", "test", "production"] as const;
const REDIS_PROTOCOLS = ["redis:", "rediss:"];

/**
 * Loads the repo-root .env for local development. In production the variables are
 * injected by the container runtime, so the file is absent and this is a no-op.
 * Variables that are already set in the environment take precedence.
 */
export function loadDotEnvFile(): void {
  const file = path.resolve(__dirname, "../../../../.env");
  if (existsSync(file)) {
    process.loadEnvFile(file);
  }
}

/**
 * Reads and validates environment variables. Fails fast with every problem listed at once,
 * so a misconfigured deployment never starts half-working.
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const problems: string[] = [];

  const requireValue = (name: string): string => {
    const value = source[name]?.trim();
    if (!value) {
      problems.push(`${name} is required`);
      return "";
    }
    return value;
  };

  const readInt = (name: string, fallback: number, min: number, max: number): number => {
    const raw = source[name]?.trim();
    if (raw === undefined || raw === "") return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < min || value > max) {
      problems.push(`${name} must be an integer between ${min} and ${max}`);
      return fallback;
    }
    return value;
  };

  const readBool = (name: string, fallback: boolean): boolean => {
    const raw = source[name]?.trim().toLowerCase();
    if (raw === undefined || raw === "") return fallback;
    if (raw === "true") return true;
    if (raw === "false") return false;
    problems.push(`${name} must be "true" or "false"`);
    return fallback;
  };

  const nodeEnvRaw = source["NODE_ENV"]?.trim() || "development";
  if (!(NODE_ENVS as readonly string[]).includes(nodeEnvRaw)) {
    problems.push(`NODE_ENV must be one of: ${NODE_ENVS.join(", ")}`);
  }
  const nodeEnv = nodeEnvRaw as Env["nodeEnv"];
  const devRateLimitMultiplier = readInt("DEV_RATE_LIMIT_MULTIPLIER", 1, 1, 1000);
  if (nodeEnv === "production" && devRateLimitMultiplier !== 1) {
    throw new Error("DEV_RATE_LIMIT_MULTIPLIER must be 1 in production");
  }

  const jwtAccessSecret = requireValue("JWT_ACCESS_SECRET");
  if (jwtAccessSecret && jwtAccessSecret.length < 32) {
    problems.push("JWT_ACCESS_SECRET must be at least 32 characters");
  }

  const corsOrigins = (source["CORS_ORIGINS"] ?? "http://localhost:3000")
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  // Optional. Empty or unset means Redis is disabled and the API runs without it.
  // Problems are reported without echoing the value, because it contains the password.
  const redisRaw = source["REDIS_URL"]?.trim() ?? "";
  let redisUrl: string | null = null;
  if (redisRaw !== "") {
    try {
      const parsed = new URL(redisRaw);
      if (!REDIS_PROTOCOLS.includes(parsed.protocol) || parsed.hostname === "") {
        problems.push("REDIS_URL must be a redis:// or rediss:// URL with a host");
      } else {
        redisUrl = redisRaw;
      }
    } catch {
      problems.push("REDIS_URL must be a redis:// or rediss:// URL with a host");
    }
  }

  // Production must state its proxy topology. A silent default of 0 is wrong behind a reverse proxy
  // (every visitor would share the proxy's address), and a wrong non-zero value trusts forged headers.
  if (nodeEnv === "production" && (source["TRUST_PROXY_HOPS"]?.trim() ?? "") === "") {
    problems.push(
      "TRUST_PROXY_HOPS is required in production: set 0 when nothing is in front of the API, or the number of reverse proxies that append to X-Forwarded-For",
    );
  }

  // Optional. When set, it must be long and must not be the JWT secret. Problems never echo the value.
  const internalKeyRaw = source["INTERNAL_SERVICE_KEY"]?.trim() ?? "";
  let internalServiceKey: string | null = null;
  if (internalKeyRaw !== "") {
    if (internalKeyRaw.length < 32) {
      problems.push("INTERNAL_SERVICE_KEY must be at least 32 characters");
    } else if (internalKeyRaw === jwtAccessSecret) {
      problems.push("INTERNAL_SERVICE_KEY must differ from JWT_ACCESS_SECRET");
    } else {
      internalServiceKey = internalKeyRaw;
    }
  }

  const env: Env = {
    nodeEnv,
    // Loopback by default. The Docker image sets API_HOST=0.0.0.0 so the published port works.
    host: source["API_HOST"]?.trim() || "127.0.0.1",
    port: readInt("API_PORT", 3001, 1, 65535),
    databaseUrl: requireValue("DATABASE_URL"),
    corsOrigins,
    jwtAccessSecret,
    accessTokenTtlSeconds: readInt("ACCESS_TOKEN_TTL_SECONDS", 900, 60, 3600),
    refreshTokenTtlDays: readInt("REFRESH_TOKEN_TTL_DAYS", 30, 1, 90),
    cookieSecure: readBool("COOKIE_SECURE", nodeEnv === "production"),
    swaggerEnabled: readBool("SWAGGER_ENABLED", nodeEnv !== "production"),
    trustProxy: readInt("TRUST_PROXY_HOPS", 0, 0, 5),
    redisUrl,
    internalServiceKey,
    serviceRateLimitPerMinute: readInt("SERVICE_RATE_LIMIT_PER_MINUTE", 600, 1, 100_000),
    devRateLimitMultiplier,
  };

  if (problems.length > 0) {
    throw new Error(`Invalid environment configuration:\n - ${problems.join("\n - ")}`);
  }
  return env;
}
