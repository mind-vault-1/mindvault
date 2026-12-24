import { useState } from "react";
import { useAsync } from "./useAsync.js";
import { fetchCatalogWithCache } from "../lib/catalogCache.js";
import type { CatalogFilters } from "../api/resources.js";

/**
 * Loads the resource catalog for the given filters through the cached catalog
 * fetcher, and reports whether the result came from a stale cache.
 *
 * @param filters - Search, price, verification, and type filters for the catalog.
 * @param T - Type of each catalog item.
 * @returns The async state (`status`, `data`, `error`, `retry`) plus `stale`
 * and `syncedAt`, the time the cached catalog was last synced.
 */
export function useCatalog<T>(filters: CatalogFilters) {
  const [stale, setStale] = useState(false);
  const [syncedAt, setSyncedAt] = useState<Date | null>(null);

  const asyncState = useAsync<T[]>(
    async (_signal) => {
      const result = await fetchCatalogWithCache(filters);
      setStale(result.stale);
      setSyncedAt(result.syncedAt);
      return result.data as T[];
    },
    [filters],
  );

  return { ...asyncState, stale, syncedAt };
}
