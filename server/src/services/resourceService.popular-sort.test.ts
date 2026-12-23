import { describe, it, expect, beforeEach, vi } from "vitest";

let currentRows: unknown[] = [];
let currentPurchaseCounts: Array<{ resourceId: string; total: number }> = [];
let catalogSelectCount = 0;
let purchaseCountSelectCount = 0;

const catalogBuilder = {
  from: () => catalogBuilder,
  innerJoin: () => catalogBuilder,
  where: () => catalogBuilder,
  orderBy: () => Promise.resolve(currentRows),
};

const countsBuilder = {
  from: () => countsBuilder,
  groupBy: () => Promise.resolve(currentPurchaseCounts),
};

vi.mock("../db/client.js", () => ({
  db: {
    select: (fields?: Record<string, unknown>) => {
      if (fields && "resourceId" in fields) {
        purchaseCountSelectCount += 1;
        return countsBuilder;
      }
      catalogSelectCount += 1;
      return catalogBuilder;
    },
  },
}));

vi.mock("../storage/supabaseStorage.js", () => ({
  uploadFile: vi.fn(),
  deleteFile: vi.fn(),
}));

vi.mock("../config.js", () => ({
  config: { CATALOG_CACHE_TTL_MS: 60_000, CATALOG_CACHE_MAX_KEYS: 200 },
}));

import {
  listCatalog,
  countCatalog,
  invalidateReads,
  __resetCatalogCache,
} from "./resourceService.js";

function row(id: string) {
  return {
    id,
    title: id,
    description: "desc",
    price: "1.00",
    resourceType: "link",
    mimeType: null,
    verificationStatus: "verified",
    publisherName: "pub",
    createdAt: new Date("2026-01-01T00:00:00Z"),
  };
}

describe("listCatalog sort=popular (#1381)", () => {
  beforeEach(() => {
    __resetCatalogCache();
    catalogSelectCount = 0;
    purchaseCountSelectCount = 0;
    currentRows = [row("fresh"), row("classic"), row("quiet")];
    currentPurchaseCounts = [
      { resourceId: "classic", total: 9 },
      { resourceId: "fresh", total: 2 },
    ];
  });

  it("orders by purchase count descending and includes purchaseCount", async () => {
    const result = await listCatalog({ sort: "popular" });

    expect(result.map((r) => r.id)).toEqual(["classic", "fresh", "quiet"]);
    expect(result.map((r) => (r as { purchaseCount: number }).purchaseCount)).toEqual([9, 2, 0]);
    expect(purchaseCountSelectCount).toBe(1);
  });

  it("keeps newest-first tie order for equal purchase counts", async () => {
    currentPurchaseCounts = [
      { resourceId: "classic", total: 5 },
      { resourceId: "quiet", total: 5 },
    ];

    const result = await listCatalog({ sort: "popular" });
    expect(result.map((r) => r.id)).toEqual(["classic", "quiet", "fresh"]);
  });

  it("applies filters before sorting and paginates the sorted sequence", async () => {
    const result = await listCatalog({
      sort: "popular",
      resourceType: "link",
      limit: 2,
      offset: 0,
    });

    expect(result.map((r) => r.id)).toEqual(["classic", "fresh"]);
    expect(await countCatalog({ sort: "popular" })).toBe(3);
  });

  it("caches purchase counts and refreshes them after a payment invalidates reads", async () => {
    const first = await listCatalog({ sort: "popular" });
    const cached = await listCatalog({ sort: "popular" });
    expect(cached).toEqual(first);
    expect(purchaseCountSelectCount).toBe(1);

    currentPurchaseCounts = [
      { resourceId: "quiet", total: 25 },
      { resourceId: "classic", total: 9 },
      { resourceId: "fresh", total: 2 },
    ];
    invalidateReads();

    const after = await listCatalog({ sort: "popular" });
    expect(after.map((r) => r.id)).toEqual(["quiet", "classic", "fresh"]);
    expect(purchaseCountSelectCount).toBe(2);
  });

  it("does not query purchase counts for other sort modes", async () => {
    await listCatalog({ sort: "newest" });
    expect(purchaseCountSelectCount).toBe(0);
  });
});
