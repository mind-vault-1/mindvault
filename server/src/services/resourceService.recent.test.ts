import { beforeEach, describe, expect, it, vi } from "vitest";

let currentRows: any[] = [];
let selectCount = 0;
let lastLimit: number | undefined;

const builder = {
  from: () => builder,
  innerJoin: () => builder,
  where: () => builder,
  orderBy: () => builder,
  limit: (value: number) => {
    lastLimit = value;
    return Promise.resolve(currentRows.slice(0, value));
  },
};

vi.mock("../db/client.js", () => ({
  db: {
    select: () => {
      selectCount += 1;
      return builder;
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

import { __resetCatalogCache, listRecentResources } from "./resourceService.js";

const newestFirst = [
  {
    id: "r3",
    title: "Newest",
    description: "latest",
    price: "1.00",
    resourceType: "link",
    verificationStatus: "verified",
    publisherName: "Carol",
    createdAt: new Date("2026-12-03T00:00:00Z"),
  },
  {
    id: "r2",
    title: "Middle",
    description: "middle",
    price: "2.00",
    resourceType: "file",
    verificationStatus: "pending",
    publisherName: "Bob",
    createdAt: new Date("2026-12-02T00:00:00Z"),
  },
  {
    id: "r1",
    title: "Oldest",
    description: "oldest",
    price: "3.00",
    resourceType: "file",
    verificationStatus: "verified",
    publisherName: "Alice",
    createdAt: new Date("2026-12-01T00:00:00Z"),
  },
];

describe("resourceService listRecentResources", () => {
  beforeEach(() => {
    __resetCatalogCache();
    currentRows = newestFirst;
    selectCount = 0;
    lastLimit = undefined;
  });

  it("returns rows newest-first with the limit applied in SQL", async () => {
    const rows = await listRecentResources(2);

    expect(rows.map((row) => row.id)).toEqual(["r3", "r2"]);
    expect(lastLimit).toBe(2);
  });

  it("defaults the limit to 20", async () => {
    await listRecentResources();

    expect(lastLimit).toBe(20);
  });

  it("caches results per limit and clears them with the catalog cache", async () => {
    const first = await listRecentResources(2);
    const second = await listRecentResources(2);

    expect(second).toEqual(first);
    expect(selectCount).toBe(1);

    await listRecentResources(1);
    expect(selectCount).toBe(2);

    __resetCatalogCache();
    await listRecentResources(2);
    expect(selectCount).toBe(3);
  });
});
