import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { computeWeakEtag, matchesIfNoneMatch } from "../utils/etag.js";

const { mockListCatalog, mockCountCatalog } = vi.hoisted(() => ({
  mockListCatalog: vi.fn(),
  mockCountCatalog: vi.fn(),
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

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use(resourceRouter);
  return app;
}

describe("GET /resources — ETag / If-None-Match (#1382)", () => {
  beforeEach(() => {
    mockListCatalog.mockReset();
    mockCountCatalog.mockReset();
  });

  it("returns a deterministic weak ETag header on 200 responses", async () => {
    const items = [{ id: "res-1", title: "Guide", price: "5.00" }];
    mockListCatalog.mockResolvedValue(items);
    mockCountCatalog.mockResolvedValue(1);

    const app = createTestApp();
    const res1 = await request(app).get("/resources");
    const res2 = await request(app).get("/resources");

    expect(res1.status).toBe(200);
    expect(res1.headers.etag).toMatch(/^W\/"[0-9a-f]{64}"$/);
    expect(res1.headers.etag).toBe(res2.headers.etag);
    expect(res1.headers.etag).toBe(
      computeWeakEtag(
        JSON.stringify([
          {
            id: "res-1",
            title: "Guide",
            price: "5.00",
            accessUrl: "http://localhost:4021/resources/res-1",
          },
        ]),
      ),
    );
  });

  it("returns 304 Not Modified with empty body when If-None-Match matches the weak ETag", async () => {
    mockListCatalog.mockResolvedValue([{ id: "res-1", title: "Guide", price: "5.00" }]);
    mockCountCatalog.mockResolvedValue(1);

    const app = createTestApp();
    const initial = await request(app).get("/resources");
    const etag = initial.headers.etag;

    const cached = await request(app).get("/resources").set("If-None-Match", etag);
    expect(cached.status).toBe(304);
    expect(cached.text).toBe("");
    expect(cached.headers.etag).toBe(etag);
    expect(cached.headers["x-total-count"]).toBe("1");
  });

  it("returns 304 for comma-separated If-None-Match lists, strong equivalents, and wildcard *", async () => {
    mockListCatalog.mockResolvedValue([{ id: "res-1", title: "Guide", price: "5.00" }]);
    mockCountCatalog.mockResolvedValue(1);

    const app = createTestApp();
    const initial = await request(app).get("/resources");
    const etag = initial.headers.etag;
    const strongEquivalent = etag.replace(/^W\//, "");

    const listMatch = await request(app)
      .get("/resources")
      .set("If-None-Match", `W/"deadbeef", ${etag}`);
    expect(listMatch.status).toBe(304);

    const strongMatch = await request(app).get("/resources").set("If-None-Match", strongEquivalent);
    expect(strongMatch.status).toBe(304);

    const wildcardMatch = await request(app).get("/resources").set("If-None-Match", "*");
    expect(wildcardMatch.status).toBe(304);
  });

  it("returns 200 with a new ETag when catalog contents change or If-None-Match does not match", async () => {
    mockListCatalog.mockResolvedValueOnce([{ id: "res-1", title: "Guide v1", price: "5.00" }]);
    mockCountCatalog.mockResolvedValueOnce(1);

    const app = createTestApp();
    const first = await request(app).get("/resources");

    mockListCatalog.mockResolvedValueOnce([{ id: "res-1", title: "Guide v2", price: "5.00" }]);
    mockCountCatalog.mockResolvedValueOnce(1);

    const second = await request(app).get("/resources").set("If-None-Match", first.headers.etag);

    expect(second.status).toBe(200);
    expect(second.headers.etag).not.toBe(first.headers.etag);
    expect(second.body[0].title).toBe("Guide v2");
  });

  it("handles empty or non-matching If-None-Match headers in helper", () => {
    const etag = computeWeakEtag("[]");
    expect(matchesIfNoneMatch(undefined, etag)).toBe(false);
    expect(matchesIfNoneMatch("   ", etag)).toBe(false);
    expect(matchesIfNoneMatch('W/"other"', etag)).toBe(false);
  });
});
