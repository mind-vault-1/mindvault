import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { Keypair } from "@stellar/stellar-sdk";

const { mockGetOnChainLease } = vi.hoisted(() => ({
  mockGetOnChainLease: vi.fn(),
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
  registryKeypair: { publicKey: () => "GTEST" },
  getResource: vi.fn(),
  getLease: vi.fn(),
  isLeaseActive: vi.fn(),
}));

vi.mock("../lib/stellarRegistry.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/stellarRegistry.js")>();
  return {
    ...actual,
    getOnChainLease: mockGetOnChainLease,
  };
});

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

import resourceRouter from "./resources.js";
import { OnChainLookupError } from "../lib/stellarRegistry.js";
import { openApiSpec } from "../openapi.js";

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use(resourceRouter);
  return app;
}

const VALID_ACCOUNT = Keypair.random().publicKey();

describe("GET /resources/:id/leases/:holder", () => {
  beforeEach(() => {
    mockGetOnChainLease.mockReset();
  });

  it("returns 200 with lease details and active flag when a lease exists", async () => {
    const lease = {
      resourceId: "res-123",
      holder: VALID_ACCOUNT,
      tier: "day",
      state: "Active",
      startLedger: 1000,
      expiryLedger: 18280,
      amountStroops: "5000000",
      amountUsdc: "0.5000000",
      txHash: "abc123",
      recordedAt: 1700000000,
      active: true,
    };
    mockGetOnChainLease.mockResolvedValue(lease);

    const res = await request(createTestApp()).get(`/resources/res-123/leases/${VALID_ACCOUNT}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(lease);
    expect(mockGetOnChainLease).toHaveBeenCalledWith("res-123", VALID_ACCOUNT);
  });

  it("returns 404 when there is no lease for the (resourceId, holder) pair", async () => {
    mockGetOnChainLease.mockResolvedValue(null);

    const res = await request(createTestApp()).get(`/resources/res-404/leases/${VALID_ACCOUNT}`);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Lease not found" });
    expect(mockGetOnChainLease).toHaveBeenCalledWith("res-404", VALID_ACCOUNT);
  });

  it("returns 400 when the Stellar address is invalid", async () => {
    const res = await request(createTestApp()).get("/resources/res-123/leases/not-a-valid-address");

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Invalid Stellar address" });
    expect(mockGetOnChainLease).not.toHaveBeenCalled();
  });

  it("returns 400 when the resource id is invalid", async () => {
    const tooLongId = "a".repeat(129);
    const res = await request(createTestApp()).get(
      `/resources/${tooLongId}/leases/${VALID_ACCOUNT}`,
    );

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Invalid resource id" });
    expect(mockGetOnChainLease).not.toHaveBeenCalled();
  });

  it("returns 503 when the on-chain lookup fails", async () => {
    mockGetOnChainLease.mockRejectedValue(new OnChainLookupError("RPC unavailable"));

    const res = await request(createTestApp()).get(`/resources/res-123/leases/${VALID_ACCOUNT}`);

    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: "Unable to fetch lease from on-chain registry" });
  });

  it("documents GET /resources/{id}/leases/{holder} in OpenAPI", () => {
    expect(openApiSpec.paths["/resources/{id}/leases/{holder}"]).toBeDefined();
    expect(openApiSpec.components.schemas.Lease).toBeDefined();
  });
});
