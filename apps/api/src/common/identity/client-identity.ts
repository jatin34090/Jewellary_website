import { createHash, timingSafeEqual } from "node:crypto";

import type { Request } from "express";
import { normalizeIp } from "@nestjs/throttler";

/**
 * Header the storefront server sends with its service key. The browser never sends it, and the
 * reverse proxy must strip it from anything arriving from outside (Phase 8, Nginx).
 */
export const SERVICE_KEY_HEADER = "x-internal-service-key";

/** The one service identity this application has: the storefront's server-side rendering. */
export const STOREFRONT_SERVICE = "storefront";

/**
 * Tracker for a browser or any other public client. It uses Express's resolved `req.ip`, which only
 * reads X-Forwarded-For through the configured proxy hops. Nothing here reads a forwarding header.
 * The `ip:` prefix keeps public counters apart from service counters, now and in the Redis tracker.
 */
export function publicTracker(req: Request): string {
  return `ip:${normalizeIp(req.ip ?? "unknown")}`;
}

/** Tracker for the storefront service identity. Constant, so every service request shares it. */
export function serviceTracker(): string {
  return `service:${STOREFRONT_SERVICE}`;
}

/** Compares two secrets without leaking their content through timing. Digests have equal length. */
export function constantTimeEqual(a: string, b: string): boolean {
  const left = createHash("sha256").update(a, "utf8").digest();
  const right = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(left, right);
}

/**
 * True only for a request that carries the exact configured service key and no Authorization header.
 * A missing, empty, repeated or wrong key is never a service request. Authorization headers always
 * mean a user request. Being a service request changes only which rate-limit counter applies. It
 * never changes authentication, role checks or ownership checks.
 */
export function isServiceRequest(req: Request, expectedKey: string | null): boolean {
  if (expectedKey === null) return false;
  if (req.headers["authorization"] !== undefined) return false;
  const presented = req.headers[SERVICE_KEY_HEADER];
  if (typeof presented !== "string" || presented.length === 0) return false;
  return constantTimeEqual(presented, expectedKey);
}

/** Tracker used by per-route limits: the service tracker for service requests, otherwise public. */
export function requestTracker(req: Request, expectedKey: string | null): string {
  return isServiceRequest(req, expectedKey) ? serviceTracker() : publicTracker(req);
}
