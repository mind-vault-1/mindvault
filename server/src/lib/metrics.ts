import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from "prom-client";

export const metricsRegistry = new Registry();

collectDefaultMetrics({ register: metricsRegistry });

// DB pool
export const dbPoolTotal = new Gauge({
  name: "db_pool_connections_total",
  help: "Total open database connections in the pool",
  registers: [metricsRegistry],
});

export const dbPoolIdle = new Gauge({
  name: "db_pool_connections_idle",
  help: "Idle database connections in the pool",
  registers: [metricsRegistry],
});

// HTTP request duration
export const httpRequestDuration = new Histogram({
  name: "http_request_duration_seconds",
  help: "HTTP request duration in seconds",
  labelNames: ["method", "route", "status_code"] as const,
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [metricsRegistry],
});

// Rate-limit rejections
export const rateLimitCounter = new Counter({
  name: "http_rate_limit_rejections_total",
  help: "Total requests rejected by rate limiting",
  labelNames: ["limiter"] as const,
  registers: [metricsRegistry],
});

// Cache hits/misses
export const cacheHits = new Counter({
  name: "cache_hits_total",
  help: "Total cache hits",
  labelNames: ["cache"] as const,
  registers: [metricsRegistry],
});

export const cacheMisses = new Counter({
  name: "cache_misses_total",
  help: "Total cache misses",
  labelNames: ["cache"] as const,
  registers: [metricsRegistry],
});

// 402 paywall hits by resource.
//
// Cardinality is bounded: once the number of distinct resource_id label values
// reaches PAYWALL_COUNTER_MAX_LABELS, any new resource ID is recorded under
// the synthetic label value "__other__" instead. This keeps scrape payload size
// and Prometheus memory use predictable regardless of catalog growth.
export const PAYWALL_COUNTER_MAX_LABELS = 100;

export const paywall402Counter = new Counter({
  name: "x402_paywall_hits_total",
  help: "Total HTTP 402 responses issued by the dynamic paywall, labelled by resource",
  labelNames: ["resource_id"] as const,
  registers: [metricsRegistry],
});

// Set of resource IDs already promoted to their own label slot.
const knownPaywallResourceIds = new Set<string>();

/**
 * Increment the 402 counter for a resource, keeping label cardinality bounded.
 * Once PAYWALL_COUNTER_MAX_LABELS distinct resource IDs have been seen, further
 * new IDs are bucketed under the "__other__" label.
 */
export function incPaywall402(resourceId: string): void {
  if (
    !knownPaywallResourceIds.has(resourceId) &&
    knownPaywallResourceIds.size >= PAYWALL_COUNTER_MAX_LABELS
  ) {
    paywall402Counter.inc({ resource_id: "__other__" });
    return;
  }
  knownPaywallResourceIds.add(resourceId);
  paywall402Counter.inc({ resource_id: resourceId });
}

/** Test helper — reset cardinality tracking between cases. */
export function __resetPaywallCounterState(): void {
  knownPaywallResourceIds.clear();
}
