import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createHash } from "node:crypto";
import type { AddressInfo } from "node:net";
import {
  NO_STORE_CACHE_CONTROL,
  PUBLIC_LEADERBOARD_CACHE_CONTROL,
  PUBLIC_READ_CACHE_CONTROL,
} from "../utils/cacheControl.js";

const {
  PUBLISHERS_MARKER,
  RESOURCES_MARKER,
  PAYMENTS_MARKER,
  VERIFICATIONS_MARKER,
  mockListCatalog,
  mockCountCatalog,
  mockGetResourceMeta,
  mockGetResourceById,
  mockDownloadFile,
  mockGetOnChainPrice,
  mockNormalizeUsdcPrice,
  mockGetResourceOnChain,
} = vi.hoisted(() => ({
  PUBLISHERS_MARKER: { __table: "publishers" },
  RESOURCES_MARKER: { __table: "resources" },
  PAYMENTS_MARKER: { __table: "payments" },
  VERIFICATIONS_MARKER: { __table: "verifications" },
  mockListCatalog: vi.fn(),
  mockCountCatalog: vi.fn(),
  mockGetResourceMeta: vi.fn(),
  mockGetResourceById: vi.fn(),
  mockDownloadFile: vi.fn(),
  mockGetOnChainPrice: vi.fn(),
  mockNormalizeUsdcPrice: vi.fn((value: string) => value),
  mockGetResourceOnChain: vi.fn(),
}));

const VALID_API_KEY = "mv_cache_test_key";
const VALID_API_KEY_HASH = createHash("sha256").update(VALID_API_KEY).digest("hex");

let publisherRows: any[] = [];
let resourceRows: any[] = [];
let paymentRows: any[] = [];
const insertedPayment: any = {
  id: "pay-1",
  resourceId: "res-1",
  payerAddress: "GBUYER",
  recipientAddress: "GCREATOR",
  amount: "1.00",
  paidAt: new Date("2026-01-01T00:00:00.000Z"),
};

vi.mock("../config.js", () => ({
  config: {
    NODE_ENV: "test",
    PORT: 4021,
    BASE_URL: "http://localhost:4021",
    WEB_APP_URL: "http://localhost:5173",
    ALLOWED_ORIGINS: undefined,
    STELLAR_NETWORK: "testnet",
    NETWORK: "stellar:testnet",
    FACILITATOR_URL: "https://www.x402.org/facilitator",
    PAY_TO: "GPLATFORM",
    VERIFICATION_PRICE: "0.10",
    OPENROUTER_MODEL: "test-model",
    MAX_FILE_SIZE_MB: 50,
    MAX_JSON_BODY_SIZE: "1mb",
    REQUEST_TIMEOUT_MS: 30_000,
    CATALOG_CACHE_TTL_MS: 10_000,
    CATALOG_CACHE_MAX_KEYS: 200,
    REQUIRE_REQUEST_SIGNATURE: false,
    REGISTRY_CONTRACT_ID: "CDLZFC3SYJYDLZ5UJHAEFFK4F55WD5FE2OQCTCNJNFBKG2MRNGLA",
    SOROBAN_RPC_URL: "https://soroban-testnet.stellar.org",
    RATE_LIMIT_VERIFY_IP_MAX: 10,
    RATE_LIMIT_VERIFY_IP_WINDOW_MS: 60_000,
    RATE_LIMIT_VERIFY_WALLET_MAX: 5,
    RATE_LIMIT_VERIFY_WALLET_WINDOW_MS: 3_600_000,
    RATE_LIMIT_PUBLISH_IP_MAX: 20,
    RATE_LIMIT_PUBLISH_IP_WINDOW_MS: 60_000,
    RATE_LIMIT_PUBLISH_WALLET_MAX: 10,
    RATE_LIMIT_PUBLISH_WALLET_WINDOW_MS: 3_600_000,
  },
}));

vi.mock("../db/schema.js", () => ({
  publishers: PUBLISHERS_MARKER,
  resources: RESOURCES_MARKER,
  payments: PAYMENTS_MARKER,
  verifications: VERIFICATIONS_MARKER,
}));

vi.mock("../db/client.js", () => ({
  db: {
    select: (_cols?: unknown) => ({
      from: (table: unknown) => {
        if (table === PUBLISHERS_MARKER) {
          return Object.assign(Promise.resolve(publisherRows), {
            where: () => Promise.resolve(publisherRows),
          });
        }
        if (table === RESOURCES_MARKER) {
          return Object.assign(Promise.resolve(resourceRows), {
            where: () => Promise.resolve(resourceRows),
          });
        }
        if (table === PAYMENTS_MARKER) {
          return Object.assign(Promise.resolve(paymentRows), {
            where: () => Promise.resolve(paymentRows),
          });
        }
        if (table === VERIFICATIONS_MARKER) {
          return {
            orderBy: () => Promise.resolve([]),
            where: () => Promise.resolve([]),
          };
        }
        throw new Error("unexpected table in select().from()");
      },
    }),
    insert: () => ({
      values: () => ({
        returning: () => Promise.resolve([insertedPayment]),
      }),
    }),
    update: () => ({
      set: () => ({
        where: () => ({
          returning: () => Promise.resolve([]),
        }),
      }),
    }),
  },
}));

vi.mock("../services/resourceService.js", () => ({
  listCatalog: mockListCatalog,
  countCatalog: mockCountCatalog,
  getResourceMeta: mockGetResourceMeta,
  getResourceById: mockGetResourceById,
  createFileResource: vi.fn(),
  createLinkResource: vi.fn(),
  getVerificationDetails: vi.fn(),
  delistResource: vi.fn(),
}));

vi.mock("../services/publisherService.js", () => ({
  registerPublisher: vi.fn(),
  getPublisherResources: vi.fn().mockResolvedValue([]),
}));

vi.mock("../storage/supabaseStorage.js", () => ({
  downloadFile: mockDownloadFile,
}));

vi.mock("../services/registryClient.js", () => ({
  NETWORK_PASSPHRASE: "Test SDF Network ; September 2015",
  registryClient: { count: vi.fn().mockResolvedValue({ result: 0 }) },
  registryKeypair: { publicKey: () => "GTEST" },
  getResource: mockGetResourceOnChain,
  setPrice: vi.fn(),
  transferOwnership: vi.fn(),
  buildRegisterTx: vi.fn(),
  submitSignedTx: vi.fn(),
}));

vi.mock("../lib/stellarRegistry.js", () => ({
  getOnChainPrice: mockGetOnChainPrice,
  normalizeUsdcPrice: mockNormalizeUsdcPrice,
  OnChainLookupError: class OnChainLookupError extends Error {},
}));

vi.mock("../lib/x402.js", () => ({
  network: "stellar:testnet",
  sharedX402ResourceServer: {},
}));

vi.mock("@x402/express", () => ({
  paymentMiddleware:
    () => (req: { headers: Record<string, unknown> }, res: any, next: () => void) => {
      if (!req.headers["x-payment"] && !req.headers["payment-signature"]) {
        res.status(402);
        res.setHeader("PAYMENT-REQUIRED", "mock-x402-challenge");
        res.json({ error: "Payment required" });
        return;
      }
      res.setHeader("PAYMENT-RESPONSE", "mock-x402-settlement");
      next();
    },
}));

vi.mock("../services/verificationService.js", () => ({
  checkOriginality: vi.fn(),
}));

vi.mock("../lib/probes.js", () => ({
  probeDatabase: vi.fn().mockResolvedValue({ ok: true }),
  probeSorobanRpc: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("../lib/rateLimit/index.js", () => ({
  getRateLimitStore: () => ({
    consume: vi
      .fn()
      .mockResolvedValue({ allowed: true, remaining: 10, resetAt: Date.now() + 60_000 }),
  }),
}));

vi.mock("../middleware/rateLimiters.js", () => ({
  publishIpRateLimit: (_req: unknown, _res: unknown, next: () => void) => next(),
  publishWalletRateLimit: (_req: unknown, _res: unknown, next: () => void) => next(),
  verifyIpRateLimit: (_req: unknown, _res: unknown, next: () => void) => next(),
  verifyWalletRateLimit: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

vi.mock("../lib/sentry.js", () => ({
  captureServerException: vi.fn(),
}));

vi.mock("../lib/logger.js", () => {
  const noop = { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn(), child: () => noop };
  return {
    rootLogger: noop,
    getLogger: () => noop,
    runWithRequestContext: (_id: string, fn: () => unknown) => fn(),
  };
});

import { createApp } from "../app.js";

describe("HTTP Cache-Control headers end-to-end (#1383)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    publisherRows = [
      {
        id: "pub-1",
        name: "Alice",
        email: "alice@example.com",
        walletAddress: "GCREATOR",
        apiKeyHash: VALID_API_KEY_HASH,
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    ];
    resourceRows = [];
    paymentRows = [];
    mockListCatalog.mockResolvedValue([]);
    mockCountCatalog.mockResolvedValue(0);
    mockGetResourceMeta.mockResolvedValue(null);
    mockGetResourceById.mockResolvedValue(null);
    mockGetOnChainPrice.mockResolvedValue({ price: "1.00", creator: "GCREATOR" });
    mockNormalizeUsdcPrice.mockImplementation((v: string) => v);
  });

  describe("GET /resources", () => {
    it("sets short public Cache-Control with stale-while-revalidate on 200 responses", async () => {
      mockListCatalog.mockResolvedValue([
        {
          id: "res-1",
          title: "Dataset",
          price: "1.00",
          resourceType: "link",
          verificationStatus: "verified",
        },
      ]);
      mockCountCatalog.mockResolvedValue(1);

      const res = await request(createApp()).get("/resources");

      expect(res.status).toBe(200);
      expect(res.headers["cache-control"]).toBe(PUBLIC_READ_CACHE_CONTROL);
      expect(res.headers["cache-control"]).toMatch(
        /^public,\s*max-age=\d+,\s*stale-while-revalidate=\d+$/,
      );
    });

    it("sets Cache-Control on filtered and paginated catalog queries", async () => {
      mockListCatalog.mockResolvedValue([]);
      mockCountCatalog.mockResolvedValue(0);

      const res = await request(createApp())
        .get("/resources")
        .query({ limit: "10", offset: "0", sort: "price_asc" });

      expect(res.status).toBe(200);
      expect(res.headers["cache-control"]).toBe(PUBLIC_READ_CACHE_CONTROL);
    });

    it("does not send public cache headers on 400 validation errors", async () => {
      const res = await request(createApp()).get("/resources").query({ limit: "999" });

      expect(res.status).toBe(400);
      expect(res.headers["cache-control"]).toBeUndefined();
    });
  });

  describe("GET /resources/:id/meta", () => {
    it("sets short public Cache-Control with stale-while-revalidate when found", async () => {
      mockGetResourceMeta.mockResolvedValue({
        id: "res-meta-1",
        title: "Image Asset",
        price: "0.50",
        resourceType: "file",
        mimeType: "image/png",
        verificationStatus: "verified",
        publisherName: "Alice",
        publisherWallet: "GCREATOR",
        tags: [],
        thumbnailPath: "res-meta-1/thumb_img.png",
        onchainStatus: "registered",
        onchainTxHash: null,
        contentHash: "abc",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
      });

      const res = await request(createApp()).get("/resources/res-meta-1/meta");

      expect(res.status).toBe(200);
      expect(res.headers["cache-control"]).toBe(PUBLIC_READ_CACHE_CONTROL);
      expect(res.body.thumbnailUrl).toBe("http://localhost:4021/resources/res-meta-1/thumbnail");
    });

    it("does not cache 404 misses", async () => {
      mockGetResourceMeta.mockResolvedValue(null);

      const res = await request(createApp()).get("/resources/missing/meta");

      expect(res.status).toBe(404);
      expect(res.headers["cache-control"]).toBeUndefined();
    });
  });

  describe("GET /publishers/leaderboard", () => {
    it("sets short public Cache-Control with stale-while-revalidate", async () => {
      resourceRows = [
        {
          id: "res-1",
          publisherId: "pub-1",
          price: "2.50",
          listed: true,
          verificationStatus: "verified",
        },
      ];
      paymentRows = [
        {
          resourceId: "res-1",
          recipientAddress: "GCREATOR",
          amount: "2.50",
          paidAt: new Date("2026-01-02T00:00:00.000Z"),
        },
      ];

      const res = await request(createApp()).get("/publishers/leaderboard");

      expect(res.status).toBe(200);
      expect(res.headers["cache-control"]).toBe(PUBLIC_LEADERBOARD_CACHE_CONTROL);
      expect(res.headers["cache-control"]).toMatch(
        /^public,\s*max-age=\d+,\s*stale-while-revalidate=\d+$/,
      );
      expect(res.body).toHaveLength(1);
      expect(res.body[0].totalEarned).toBe("2.5000");
    });

    it("keeps authenticated publisher routes free of public cache headers", async () => {
      const res = await request(createApp()).get("/publishers/me").set("x-api-key", VALID_API_KEY);

      expect(res.status).toBe(200);
      expect(res.headers["cache-control"]).toBeUndefined();
    });
  });

  describe("GET /resources/:id (paywalled content)", () => {
    it("never caches 402 payment challenge responses", async () => {
      resourceRows = [
        {
          id: "res-paid-1",
          listed: true,
          price: "1.00",
          walletAddress: "GCREATOR",
          title: "Premium Report",
          resourceType: "link",
          externalUrl: "https://secret.example.com/report",
          onchainStatus: "none",
        },
      ];

      const res = await request(createApp()).get("/resources/res-paid-1");

      expect(res.status).toBe(402);
      expect(res.headers["cache-control"]).toBe(NO_STORE_CACHE_CONTROL);
      expect(res.headers["cache-control"]).toContain("no-store");
      expect(res.headers["cache-control"]).not.toContain("public");
    });

    it("never caches delivered link responses after payment", async () => {
      resourceRows = [
        {
          id: "res-paid-link",
          listed: true,
          price: "1.00",
          walletAddress: "GCREATOR",
          title: "Premium Link",
          resourceType: "link",
          externalUrl: "https://secret.example.com/asset",
          onchainStatus: "none",
        },
      ];

      const res = await request(createApp())
        .get("/resources/res-paid-link")
        .set("x-payment", "valid-mock-payment");

      expect(res.status).toBe(200);
      expect(res.headers["cache-control"]).toBe(NO_STORE_CACHE_CONTROL);
      expect(res.body.url).toBe("https://secret.example.com/asset");
      expect(res.body.receipt.paymentId).toBe("pay-1");
    });

    it("never caches delivered file download responses after payment", async () => {
      resourceRows = [
        {
          id: "res-paid-file",
          listed: true,
          price: "1.00",
          walletAddress: "GCREATOR",
          title: "Premium PDF",
          resourceType: "file",
          storagePath: "res-paid-file/report.pdf",
          onchainStatus: "none",
        },
      ];
      mockDownloadFile.mockResolvedValue({
        buffer: Buffer.from("%PDF-1.4"),
        mimeType: "application/pdf",
      });

      const res = await request(createApp())
        .get("/resources/res-paid-file")
        .set("x-payment", "valid-mock-payment");

      expect(res.status).toBe(200);
      expect(res.headers["cache-control"]).toBe(NO_STORE_CACHE_CONTROL);
      expect(res.headers["content-disposition"]).toBe('attachment; filename="report.pdf"');
      expect(res.headers["x-payment-id"]).toBe("pay-1");
    });

    it("never caches paywall error responses (404, 409, 503, 500)", async () => {
      // 404 missing resource
      resourceRows = [];
      const notFoundRes = await request(createApp()).get("/resources/does-not-exist");
      expect(notFoundRes.status).toBe(404);
      expect(notFoundRes.headers["cache-control"]).toBe(NO_STORE_CACHE_CONTROL);

      // 409 price mismatch
      resourceRows = [
        {
          id: "res-mismatch",
          listed: true,
          price: "1.00",
          walletAddress: "GCREATOR",
          title: "Mismatch",
          resourceType: "link",
          onchainStatus: "none",
        },
      ];
      mockGetOnChainPrice.mockResolvedValueOnce({ price: "2.00", creator: "GCREATOR" });
      const mismatchRes = await request(createApp()).get("/resources/res-mismatch");
      expect(mismatchRes.status).toBe(409);
      expect(mismatchRes.headers["cache-control"]).toBe(NO_STORE_CACHE_CONTROL);

      // 503 chain unavailable
      mockGetOnChainPrice.mockRejectedValueOnce(new Error("RPC down"));
      const chainErrRes = await request(createApp()).get("/resources/res-mismatch");
      expect(chainErrRes.status).toBe(503);
      expect(chainErrRes.headers["cache-control"]).toBe(NO_STORE_CACHE_CONTROL);

      // 500 missing storagePath after payment
      resourceRows = [
        {
          id: "res-no-storage",
          listed: true,
          price: "1.00",
          walletAddress: "GCREATOR",
          title: "Broken File",
          resourceType: "file",
          storagePath: null,
          onchainStatus: "none",
        },
      ];
      const missingFileRes = await request(createApp())
        .get("/resources/res-no-storage")
        .set("x-payment", "valid-mock-payment");
      expect(missingFileRes.status).toBe(500);
      expect(missingFileRes.headers["cache-control"]).toBe(NO_STORE_CACHE_CONTROL);

      // 500 unhandled storage download error via global error handler
      resourceRows = [
        {
          id: "res-storage-err",
          listed: true,
          price: "1.00",
          walletAddress: "GCREATOR",
          title: "Storage Failure",
          resourceType: "file",
          storagePath: "res-storage-err/file.bin",
          onchainStatus: "none",
        },
      ];
      mockDownloadFile.mockRejectedValueOnce(new Error("storage unavailable"));
      const storageErrRes = await request(createApp())
        .get("/resources/res-storage-err")
        .set("x-payment", "valid-mock-payment");
      expect(storageErrRes.status).toBe(500);
      expect(storageErrRes.headers["cache-control"]).toBe(NO_STORE_CACHE_CONTROL);
    });

    it("preserves private, no-store on HEAD requests to paywalled resources", async () => {
      resourceRows = [
        {
          id: "res-head-paid",
          listed: true,
          price: "1.00",
          walletAddress: "GCREATOR",
          title: "Head Test",
          resourceType: "link",
          externalUrl: "https://secret.example.com/head",
          onchainStatus: "none",
        },
      ];

      const res = await request(createApp()).head("/resources/res-head-paid");

      expect(res.status).toBe(402);
      expect(res.headers["cache-control"]).toBe(NO_STORE_CACHE_CONTROL);
    });
  });

  describe("Compression and middleware compatibility", () => {
    it("preserves Cache-Control when response compression is active", async () => {
      const largeCatalog = Array.from({ length: 20 }, (_, i) => ({
        id: `res-${i}`,
        title: `Large Dataset Resource ${i}`,
        description: "A".repeat(120),
        price: "1.00",
        resourceType: "link",
        verificationStatus: "verified",
      }));
      mockListCatalog.mockResolvedValue(largeCatalog);
      mockCountCatalog.mockResolvedValue(20);

      const res = await request(createApp()).get("/resources").set("Accept-Encoding", "gzip");

      expect(res.status).toBe(200);
      expect(res.headers["cache-control"]).toBe(PUBLIC_READ_CACHE_CONTROL);
      expect(res.headers["content-encoding"]).toBe("gzip");
    });

    it("preserves Cache-Control on HEAD /resources", async () => {
      mockListCatalog.mockResolvedValue([]);
      mockCountCatalog.mockResolvedValue(0);

      const res = await request(createApp()).head("/resources");

      expect(res.status).toBe(200);
      expect(res.headers["cache-control"]).toBe(PUBLIC_READ_CACHE_CONTROL);
    });
  });

  describe("GET /resources/:id/thumbnail regression check", () => {
    it("preserves long-lived immutable Cache-Control on thumbnails", async () => {
      mockGetResourceById.mockResolvedValue({
        id: "img-1",
        storagePath: "img-1/photo.png",
        mimeType: "image/png",
      });
      mockDownloadFile.mockResolvedValue({
        buffer: Buffer.from("pngbytes"),
        mimeType: "image/png",
      });

      const res = await request(createApp()).get("/resources/img-1/thumbnail");

      expect(res.status).toBe(200);
      expect(res.headers["cache-control"]).toBe("public, max-age=31536000");
    });
  });

  describe("Live HTTP loopback wire verification", () => {
    it("emits exact Cache-Control headers over real TCP HTTP requests", async () => {
      mockListCatalog.mockResolvedValue([
        {
          id: "live-1",
          title: "Live Resource",
          price: "1.00",
          resourceType: "link",
          verificationStatus: "verified",
        },
      ]);
      mockCountCatalog.mockResolvedValue(1);
      mockGetResourceMeta.mockResolvedValue({
        id: "live-1",
        title: "Live Resource",
        price: "1.00",
        resourceType: "link",
        mimeType: null,
        verificationStatus: "verified",
        publisherName: "Alice",
        publisherWallet: "GCREATOR",
        tags: [],
        thumbnailPath: null,
        onchainStatus: "registered",
        onchainTxHash: null,
        contentHash: "abc",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
      });
      resourceRows = [
        {
          id: "live-1",
          listed: true,
          price: "1.00",
          walletAddress: "GCREATOR",
          title: "Live Resource",
          resourceType: "link",
          externalUrl: "https://secret.example.com/live",
          onchainStatus: "none",
        },
      ];

      const app = createApp();
      const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
        const s = app.listen(0, "127.0.0.1", () => resolve(s));
      });

      try {
        const { port } = server.address() as AddressInfo;
        const base = `http://127.0.0.1:${port}`;

        const catalogRes = await fetch(`${base}/resources`);
        expect(catalogRes.status).toBe(200);
        expect(catalogRes.headers.get("cache-control")).toBe(PUBLIC_READ_CACHE_CONTROL);

        const metaRes = await fetch(`${base}/resources/live-1/meta`);
        expect(metaRes.status).toBe(200);
        expect(metaRes.headers.get("cache-control")).toBe(PUBLIC_READ_CACHE_CONTROL);

        const leaderboardRes = await fetch(`${base}/publishers/leaderboard`);
        expect(leaderboardRes.status).toBe(200);
        expect(leaderboardRes.headers.get("cache-control")).toBe(PUBLIC_LEADERBOARD_CACHE_CONTROL);

        const unpaidRes = await fetch(`${base}/resources/live-1`);
        expect(unpaidRes.status).toBe(402);
        expect(unpaidRes.headers.get("cache-control")).toBe(NO_STORE_CACHE_CONTROL);

        const paidRes = await fetch(`${base}/resources/live-1`, {
          headers: { "x-payment": "valid-mock-payment" },
        });
        expect(paidRes.status).toBe(200);
        expect(paidRes.headers.get("cache-control")).toBe(NO_STORE_CACHE_CONTROL);
      } finally {
        await new Promise<void>((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
        });
      }
    });
  });
});
