import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const { mockListRecentResources } = vi.hoisted(() => ({
  mockListRecentResources: vi.fn(),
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
  listRecentResources: mockListRecentResources,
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
  registryKeypair: { publicKey: () => "GTEST" },
}));

const { mockDynamicPaywall } = vi.hoisted(() => ({
  mockDynamicPaywall: vi.fn((_req: unknown, _res: unknown, next: () => void) => next()),
}));

vi.mock("../middleware/dynamicPaywall.js", () => ({
  dynamicPaywall: mockDynamicPaywall,
}));

vi.mock("../lib/logger.js", () => ({
  getLogger: () => ({
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  }),
}));

import resourceRouter from "./resources.js";

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use(resourceRouter);
  return app;
}

describe("GET /resources/recent", () => {
  beforeEach(() => {
    mockListRecentResources.mockReset();
    mockListRecentResources.mockResolvedValue([]);
    mockDynamicPaywall.mockClear();
  });

  it("returns the newest resources with an accessUrl", async () => {
    mockListRecentResources.mockResolvedValue([
      { id: "r2", title: "Newest", createdAt: "2026-12-02T00:00:00Z" },
      { id: "r1", title: "Older", createdAt: "2026-12-01T00:00:00Z" },
    ]);

    const res = await request(createTestApp()).get("/resources/recent");

    expect(res.status).toBe(200);
    expect(mockListRecentResources).toHaveBeenCalledWith(20);
    expect(res.body.map((r: { id: string }) => r.id)).toEqual(["r2", "r1"]);
    expect(res.body[0].accessUrl).toBe("http://localhost:4021/resources/r2");
  });

  it("passes a custom limit through to listRecentResources", async () => {
    await request(createTestApp()).get("/resources/recent").query({ limit: "5" });

    expect(mockListRecentResources).toHaveBeenCalledWith(5);
  });

  it("returns 400 for a non-numeric limit", async () => {
    const res = await request(createTestApp()).get("/resources/recent").query({ limit: "abc" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBeDefined();
    expect(mockListRecentResources).not.toHaveBeenCalled();
  });

  it("returns 400 for limit below 1", async () => {
    const res = await request(createTestApp()).get("/resources/recent").query({ limit: "0" });

    expect(res.status).toBe(400);
    expect(mockListRecentResources).not.toHaveBeenCalled();
  });

  it("returns 400 for limit above the catalog maximum", async () => {
    const res = await request(createTestApp()).get("/resources/recent").query({ limit: "101" });

    expect(res.status).toBe(400);
    expect(mockListRecentResources).not.toHaveBeenCalled();
  });

  it("rejects unknown query params", async () => {
    const res = await request(createTestApp()).get("/resources/recent").query({ offset: "1" });

    expect(res.status).toBe(400);
    expect(mockListRecentResources).not.toHaveBeenCalled();
  });

  it("is matched before the paywalled /resources/:id route", async () => {
    const res = await request(createTestApp()).get("/resources/recent");

    expect(res.status).toBe(200);
    expect(mockDynamicPaywall).not.toHaveBeenCalled();
  });
});
