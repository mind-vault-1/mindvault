import type { NextFunction, Request, Response } from "express";

/**
 * Short public cache hints for catalog and resource preview reads.
 * `max-age=10` matches `CATALOG_CACHE_TTL_MS` (10s), while
 * `stale-while-revalidate=30` lets shared caches serve briefly stale
 * responses while refreshing in the background.
 */
export const PUBLIC_READ_CACHE_CONTROL = "public, max-age=10, stale-while-revalidate=30";

/**
 * Short public cache hint for the creator leaderboard.
 */
export const PUBLIC_LEADERBOARD_CACHE_CONTROL = "public, max-age=30, stale-while-revalidate=60";

/**
 * Explicit non-cacheable directive for paywalled content and payment-gated
 * responses so neither shared proxies nor private browser caches store
 * gated payloads or x402 challenges.
 */
export const NO_STORE_CACHE_CONTROL = "private, no-store";

/**
 * Route middleware that marks paywalled responses as non-cacheable before
 * payment verification or content delivery runs.
 */
export function noStorePaywalledResponse(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader("Cache-Control", NO_STORE_CACHE_CONTROL);
  next();
}
