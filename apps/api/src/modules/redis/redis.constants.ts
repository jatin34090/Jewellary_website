/** Injection token for the shared Redis client. The provider value is null when REDIS_URL is unset. */
export const REDIS = Symbol("REDIS");

/** How long one connection attempt may take before it counts as failed. */
export const REDIS_CONNECT_TIMEOUT_MS = 2_000;

/** How long a readiness check waits for PING before reporting Redis as unreachable. */
export const REDIS_PING_TIMEOUT_MS = 1_000;

/** How long shutdown waits for a graceful QUIT before the connection is dropped. */
export const REDIS_SHUTDOWN_TIMEOUT_MS = 2_000;
