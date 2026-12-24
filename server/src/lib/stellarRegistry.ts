import { LeaseTier, type Lease } from "@mindvault/registry-client";
import { getLease, getResource, isLeaseActive } from "../services/registryClient.js";

// USDC on Stellar uses 7 decimal places. The on-chain registry stores prices
// as i128 stroops (price * 10^7); the DB stores them as plain USDC strings
// (e.g. "0.50"). To compare safely we normalize both sides to the same fixed
// 7-decimal string without going through floating point.
const USDC_DECIMALS = 7;
const STROOPS_PER_USDC = 10n ** BigInt(USDC_DECIMALS);

const DEFAULT_TTL_MS = 5 * 60 * 1000;

export class OnChainLookupError extends Error {
  public readonly cause?: unknown;
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "OnChainLookupError";
    this.cause = cause;
  }
}

interface CacheEntry {
  price: string;
  creator: string;
  fetchedAt: number;
}

export interface PriceCache {
  get(resourceId: string): CacheEntry | undefined;
  set(resourceId: string, entry: CacheEntry): void;
  delete(resourceId: string): void;
  clear(): void;
}

// Factory so tests can hold their own cache instance and reset between cases
// without leaking state across test files.
export function createCache(): PriceCache {
  const store = new Map<string, CacheEntry>();
  return {
    get: (k) => store.get(k),
    set: (k, v) => {
      store.set(k, v);
    },
    delete: (k) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
  };
}

const defaultCache = createCache();

export function stroopsToUsdc(stroops: bigint): string {
  const negative = stroops < 0n;
  const abs = negative ? -stroops : stroops;
  const whole = abs / STROOPS_PER_USDC;
  const frac = abs % STROOPS_PER_USDC;
  const fracStr = frac.toString().padStart(USDC_DECIMALS, "0");
  return `${negative ? "-" : ""}${whole}.${fracStr}`;
}

export function normalizeUsdcPrice(price: string): string {
  const trimmed = price.trim();
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
    throw new Error(`Invalid USDC price string: ${price}`);
  }
  const negative = trimmed.startsWith("-");
  const body = negative ? trimmed.slice(1) : trimmed;
  const [whole, frac = ""] = body.split(".");
  const fracPadded = (frac + "0".repeat(USDC_DECIMALS)).slice(0, USDC_DECIMALS);
  return `${negative ? "-" : ""}${BigInt(whole).toString()}.${fracPadded}`;
}

export interface OnChainPrice {
  price: string;
  creator: string;
  cached: boolean;
}

export interface GetOnChainPriceOptions {
  cache?: PriceCache;
  now?: () => number;
  ttlMs?: number;
  fetcher?: (id: string) => Promise<{ price: bigint; creator: string } | null>;
}

async function defaultFetcher(id: string) {
  const resource = await getResource(id);
  if (!resource) return null;
  return { price: BigInt(resource.price as unknown as bigint), creator: resource.creator };
}

export async function getOnChainPrice(
  resourceId: string,
  options: GetOnChainPriceOptions = {},
): Promise<OnChainPrice> {
  const cache = options.cache ?? defaultCache;
  const now = options.now ?? Date.now;
  const ttl = options.ttlMs ?? DEFAULT_TTL_MS;
  const fetcher = options.fetcher ?? defaultFetcher;

  const cached = cache.get(resourceId);
  if (cached && now() - cached.fetchedAt < ttl) {
    return { price: cached.price, creator: cached.creator, cached: true };
  }

  let record: { price: bigint; creator: string } | null;
  try {
    record = await fetcher(resourceId);
  } catch (err) {
    throw new OnChainLookupError(`Failed to read on-chain record for resource ${resourceId}`, err);
  }
  if (!record) {
    throw new OnChainLookupError(`Resource ${resourceId} not found on-chain`);
  }

  const price = stroopsToUsdc(record.price);
  cache.set(resourceId, { price, creator: record.creator, fetchedAt: now() });
  return { price, creator: record.creator, cached: false };
}

export type LeaseTierName = "hour" | "day" | "week";

export interface OnChainLease {
  resourceId: string;
  holder: string;
  tier: LeaseTierName;
  state: string;
  startLedger: number;
  expiryLedger: number;
  amountStroops: string;
  amountUsdc: string;
  txHash: string;
  recordedAt: number;
  active: boolean;
}

export interface GetOnChainLeaseOptions {
  fetchLease?: (resourceId: string, holder: string) => Promise<Lease | null>;
  fetchLeaseActive?: (resourceId: string, holder: string) => Promise<boolean>;
}

function leaseTierName(tier: LeaseTier): LeaseTierName {
  return tier === LeaseTier.Week ? "week" : tier === LeaseTier.Day ? "day" : "hour";
}

function leaseStateName(state: Lease["state"]): string {
  return typeof state === "string" ? state : (state as { tag: string }).tag;
}

/**
 * Check whether a `(resourceId, holder)` lease is currently active on-chain.
 */
export async function getLeaseIsActive(
  resourceId: string,
  holder: string,
  fetchLeaseActive: (resourceId: string, holder: string) => Promise<boolean> = isLeaseActive,
): Promise<boolean> {
  try {
    return await fetchLeaseActive(resourceId, holder);
  } catch (err) {
    throw new OnChainLookupError(
      `Failed to check on-chain lease status for resource ${resourceId} and holder ${holder}`,
      err,
    );
  }
}

/**
 * Fetch a `(resourceId, holder)` lease and its active status from the on-chain
 * vault registry. Returns `null` when no lease exists for the pair.
 */
export async function getOnChainLease(
  resourceId: string,
  holder: string,
  options: GetOnChainLeaseOptions = {},
): Promise<OnChainLease | null> {
  const fetchLease = options.fetchLease ?? getLease;
  const fetchLeaseActive = options.fetchLeaseActive ?? isLeaseActive;

  let lease: Lease | null;
  let active: boolean;
  try {
    [lease, active] = await Promise.all([
      fetchLease(resourceId, holder),
      fetchLeaseActive(resourceId, holder),
    ]);
  } catch (err) {
    throw new OnChainLookupError(
      `Failed to read on-chain lease for resource ${resourceId} and holder ${holder}`,
      err,
    );
  }

  if (!lease) {
    return null;
  }

  const amount = BigInt(lease.amount as unknown as bigint);
  return {
    resourceId: lease.resource_id,
    holder: lease.holder,
    tier: leaseTierName(lease.tier),
    state: leaseStateName(lease.state),
    startLedger: lease.start_ledger,
    expiryLedger: lease.expiry_ledger,
    amountStroops: amount.toString(),
    amountUsdc: stroopsToUsdc(amount),
    txHash: lease.tx_hash,
    recordedAt: lease.recorded_at,
    active,
  };
}
