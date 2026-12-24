import { Router, type Router as RouterType } from "express";
import { getLogger } from "../lib/logger.js";
import { createTtlCache } from "../lib/ttlCache.js";
import { getTopTags, type TopTag } from "../services/registryClient.js";

const router: RouterType = Router();

// The contract stores at most 20 tag entries (TOP_TAGS_CAP), so cap there.
export const TOP_TAGS_DEFAULT_LIMIT = 10;
export const TOP_TAGS_MAX_LIMIT = 20;
const TOP_TAGS_CACHE_TTL_MS = 60_000;

const topTagsCache = createTtlCache<TopTag[]>({
  defaultTtlMs: TOP_TAGS_CACHE_TTL_MS,
  maxSize: TOP_TAGS_MAX_LIMIT,
  cacheName: "top_tags",
});

/** Drop cached top-tag pages (used by tests). */
export function clearTopTagsCache(): void {
  topTagsCache.clear();
}

// GET /tags/top — most popular resource tags (public, cached)
router.get("/tags/top", async (req, res) => {
  const rawLimit = req.query.limit;
  let limit = TOP_TAGS_DEFAULT_LIMIT;
  if (rawLimit !== undefined) {
    if (typeof rawLimit !== "string" || !/^\d+$/.test(rawLimit)) {
      res.status(400).json({ error: "limit must be a positive integer" });
      return;
    }
    limit = Number(rawLimit);
    if (limit < 1) {
      res.status(400).json({ error: "limit must be a positive integer" });
      return;
    }
    limit = Math.min(limit, TOP_TAGS_MAX_LIMIT);
  }

  const cacheKey = String(limit);
  const cached = topTagsCache.get(cacheKey);
  res.set("Cache-Control", "public, max-age=60");
  if (cached) {
    res.json(cached);
    return;
  }

  try {
    const tags = await getTopTags(limit);
    topTagsCache.set(cacheKey, tags);
    res.json(tags);
  } catch (err) {
    getLogger().error({ err, event: "top_tags_failed" }, "GET /tags/top failed");
    res.status(503).json({
      error: "registry_unavailable",
      message: "Unable to fetch top tags. Please try again later.",
    });
  }
});

export default router;
