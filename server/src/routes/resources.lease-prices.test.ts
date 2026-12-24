import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const { mockGetLeasePrice } = vi.hoisted(() => ({
  mockGetLeasePrice: vi.fn(),
}));

vi.mock("../config.js", () => ({
  config: {
    BASE_URL: "http://localhost:4021",
    MAX_FILE_SIZE_MB: 50,
  },
}));

vi.mock("../services/resourceService.js", () => ({
  listCatalog: vi.fn(),
  countCatalog: vi.fn(),
  createFileResource: vi.fn(),
  createLinkResource: vi.fn(),
  getResourceMeta: vi.fn(),
  getVerificationDetails: vi.fn(),
  delistResource: vi.fn(),
  getResourceById: vi.fn(),
}));

vi.mock("../storage/supabaseStorage.js", () => ({
  downloadFile: vi.fn(),
}));

vi.mock("../db/client.js", () => ({
  db: {
    insert: vi.fn(),
    select: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock("../middleware/rateLimiters.js", () => ({
  publishIpRateLimit: (_req: unknown, _res: unknown, next: () => void) => next(),
  publishWalletRateLimit: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

vi.mock("../lib/idempotency.js", () => ({
  getIdempotencyStore: () => ({
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
  }),
  idempotencyCacheKey: vi.fn(),
}));

vi.mock("../services/registryClient.js", () => ({
  NETWORK_PASSPHRASE: "Test SDF Network ; September 2015",
  registryClient: {},
  setPrice: vi.fn(),
  transferOwnership: vi.fn(),
  buildRegisterTx: vi.fn(),
  submitSignedTx: vi.fn(),
  getLeasePrice: mockGetLeasePrice,
  registryKeypair: { publicKey: () => "GTEST" },
}));

vi.mock("../middleware/dynamicPaywall.js", () => ({
  dynamicPaywall: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

vi.mock("../lib/logger.js", () => ({
  getLogger: () => ({
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  }),
}));

import resourceRouter, { __resetLeasePricesCache } from "./resources.js";
import { LeaseTier } from "@mindvault/registry-client";

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use(resourceRouter);
  return app;
}

describe("GET /resources/:id/lease-prices (#1378)", () => {
  beforeEach(() => {
    mockGetLeasePrice.mockReset();
    __resetLeasePricesCache();
  });

  it("returns hour, day and week prices as USDC decimal strings", async () => {
    mockGetLeasePrice.mockImplementation(async (_id: string, tier: LeaseTier) => {
      if (tier === LeaseTier.Hour) return 5_000_000n; // 0.5 USDC
      if (tier === LeaseTier.Day) return 25_000_000n; // 2.5 USDC
      return 100_000_000n; // 10 USDC
    });

    const res = await request(createTestApp()).get("/resources/res1/lease-prices");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      resourceId: "res1",
      prices: {
        hour: "0.5",
        day: "2.5",
        week: "10",
      },
    });
  });

  it("calls lease_price for each tier", async () => {
    mockGetLeasePrice.mockResolvedValue(1_000_000n);

    await request(createTestApp()).get("/resources/res1/lease-prices").expect(200);

    expect(mockGetLeasePrice).toHaveBeenCalledTimes(3);
    expect(mockGetLeasePrice).toHaveBeenCalledWith("res1", LeaseTier.Hour);
    expect(mockGetLeasePrice).toHaveBeenCalledWith("res1", LeaseTier.Day);
    expect(mockGetLeasePrice).toHaveBeenCalledWith("res1", LeaseTier.Week);
  });

  it("serves repeated requests from the short-lived cache", async () => {
    mockGetLeasePrice.mockResolvedValue(1_000_000n);

    await request(createTestApp()).get("/resources/res1/lease-prices").expect(200);
    const second = await request(createTestApp()).get("/resources/res1/lease-prices");

    expect(second.status).toBe(200);
    expect(mockGetLeasePrice).toHaveBeenCalledTimes(3);
  });

  it("returns 404 when the resource is not found on-chain", async () => {
    const notFound = Object.assign(new Error("NotFound"), { notFound: true });
    mockGetLeasePrice.mockRejectedValue(notFound);

    const res = await request(createTestApp()).get("/resources/missing/lease-prices");

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Resource not found");
  });

  it("returns 502 when the registry call fails", async () => {
    mockGetLeasePrice.mockRejectedValue(new Error("rpc unavailable"));

    const res = await request(createTestApp()).get("/resources/res1/lease-prices");

    expect(res.status).toBe(502);
    expect(res.body.error).toBe("Failed to fetch lease prices");
  });
});
