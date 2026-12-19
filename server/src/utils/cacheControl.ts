/**
 * Cache-Control header values for public read endpoints vs. paywalled responses (#1383).
 */
export const PUBLIC_READ_CACHE_CONTROL = "public, max-age=10, stale-while-revalidate=30";
export const PAYWALLED_CACHE_CONTROL = "private, no-store";
