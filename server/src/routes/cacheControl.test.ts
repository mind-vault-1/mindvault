import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { PAYWALLED_CACHE_CONTROL, PUBLIC_READ_CACHE_CONTROL } from "../utils/cacheControl.js";

const {
  mockListCatalog,
  mockCountCatalog,
  mockGetResourceMeta,
  mockDownloadFile,
  PUBLISHERS_MARKER,
  RESOURCES_MARKER,
  PAYMENTS_MARKER,
} = vi.hoisted(() => ({
  mockListCatalog: vi.fn(),
  mockCountCatalog: vi.fn(),
  mockGetResourceMeta: vi.fn(),
  mockDownloadFile: vi.fn(),
  PUBLISHERS_MARKER: { __table: "publishers" },
  RESOURCES_MARKER: { __table: "resources" },
  PAYMENTS_MARKER: { __table: "payments" },
}));

let paywalledResource: any = null;

vi.mock("../db/schema.js", () => ({
  publishers: PUBLISHERS_MARKER,
  resources: RESOURCES_MARKER,
  payments: PAYMENTS_MARKER,
}));

vi.mock("../db/client.js", () => ({
  db: {
    select: () => ({
      from: (table: unknown) => {
        if (table === PUBLISHERS_MARKER) return Promise.resolve([]);
        if (table === RESOURCES_MARKER) return Promise.resolve([]);
        if (table === PAYMENTS_MARKER) return Promise.resolve([]);
        return Promise.resolve([]);
      },
    }),
    insert: () => ({
      values: (vals: any) => ({
        returning: () =>
          Promise.resolve([{ id: "pay-1", paidAt: new Date("2026-03-01T00:00:00.000Z"), ...vals }]),
      }),
    }),
    update: vi.fn(),
  },
}));

vi.mock("../config.js", () => ({
  config: {
    BASE_URL: "http://localhost:4021",
    MAX_FILE_SIZE_MB: 50,
  },
}));

vi.mock("../services/resourceService.js", () => ({
  listCatalog: mockListCatalog,
  countCatalog: mockCountCatalog,
  createFileResource: vi.fn(),
  createLinkResource: vi.fn(),
  getResourceMeta: mockGetResourceMeta,
  getVerificationDetails: vi.fn(),
  delistResource: vi.fn(),
  getResourceById: vi.fn(),
}));

vi.mock("../services/publisherService.js", () => ({
  registerPublisher: vi.fn(),
  getPublisherResources: vi.fn(),
}));

vi.mock("../storage/supabaseStorage.js", () => ({
  downloadFile: mockDownloadFile,
}));

vi.mock("../middleware/rateLimiters.js", () => ({
  publishIpRateLimit: (_req: unknown, _res: unknown, next: () => void) => next(),
  publishWalletRateLimit: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

vi.mock("../lib/idempotency.js", () => ({
  getIdempotencyStore: () => ({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }),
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

vi.mock("../middleware/dynamicPaywall.js", () => ({
  dynamicPaywall: (req: any, _res: unknown, next: () => void) => {
    req.resource = paywalledResource;
    next();
  },
}));

vi.mock("../lib/logger.js", () => ({
  getLogger: () => ({
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  }),
}));

import resourceRouter from "./resources.js";
import publisherRouter from "./publishers.js";

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use(resourceRouter);
  app.use(publisherRouter);
  return app;
}

describe("Cache-Control headers on public read vs paywalled endpoints (#1383)", () => {
  beforeEach(() => {
    mockListCatalog.mockReset().mockResolvedValue([]);
    mockCountCatalog.mockReset().mockResolvedValue(0);
    mockGetResourceMeta.mockReset();
    mockDownloadFile.mockReset();
    paywalledResource = null;
  });

  it("sets public short max-age with stale-while-revalidate on GET /resources", async () => {
    const res = await request(createTestApp()).get("/resources");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe(PUBLIC_READ_CACHE_CONTROL);
  });

  it("sets public short max-age with stale-while-revalidate on GET /resources/:id/meta", async () => {
    mockGetResourceMeta.mockResolvedValue({
      id: "res-1",
      title: "Doc",
      price: "1.00",
      mimeType: "application/pdf",
    });

    const res = await request(createTestApp()).get("/resources/res-1/meta");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe(PUBLIC_READ_CACHE_CONTROL);
  });

  it("sets public short max-age with stale-while-revalidate on GET /publishers/leaderboard", async () => {
    const res = await request(createTestApp()).get("/publishers/leaderboard");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe(PUBLIC_READ_CACHE_CONTROL);
  });

  it("sets private, no-store on paywalled link and file responses from GET /resources/:id", async () => {
    paywalledResource = {
      id: "res-link",
      resourceType: "link",
      externalUrl: "https://secret.example.com/report",
      walletAddress: "GALICE",
      price: "5.00",
    };
    const linkRes = await request(createTestApp()).get("/resources/res-link");
    expect(linkRes.status).toBe(200);
    expect(linkRes.headers["cache-control"]).toBe(PAYWALLED_CACHE_CONTROL);

    paywalledResource = {
      id: "res-file",
      resourceType: "file",
      storagePath: "res-file/report.pdf",
      walletAddress: "GALICE",
      price: "5.00",
    };
    mockDownloadFile.mockResolvedValue({
      buffer: Buffer.from("secret pdf"),
      mimeType: "application/pdf",
    });
    const fileRes = await request(createTestApp()).get("/resources/res-file");
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers["cache-control"]).toBe(PAYWALLED_CACHE_CONTROL);
  });
});
