import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import express from "express";
import request from "supertest";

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

const CATALOG = [
  { id: "r1", title: "First", price: "1.00" },
  { id: "r2", title: "Second", price: "2.00" },
];

describe("GET /resources ETag and If-None-Match", () => {
  beforeEach(() => {
    mockListCatalog.mockReset();
    mockListCatalog.mockResolvedValue(CATALOG);
    mockCountCatalog.mockReset();
    mockCountCatalog.mockResolvedValue(CATALOG.length);
  });

  it("returns the expected payload and a weak ETag derived from the body", async () => {
    const res = await request(createTestApp()).get("/resources");

    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      { ...CATALOG[0], accessUrl: "http://localhost:4021/resources/r1" },
      { ...CATALOG[1], accessUrl: "http://localhost:4021/resources/r2" },
    ]);

    const expected = `W/"${createHash("sha256").update(res.text, "utf8").digest("hex")}"`;
    expect(res.headers.etag).toBe(expected);
    expect(res.headers.etag).toMatch(/^W\/"[0-9a-f]+"$/);
  });

  it("returns 304 with no body when If-None-Match matches the current ETag", async () => {
    const app = createTestApp();
    const first = await request(app).get("/resources");
    expect(first.status).toBe(200);
    const etag = first.headers.etag;
    expect(etag).toBeDefined();

    const second = await request(app).get("/resources").set("If-None-Match", etag);

    expect(second.status).toBe(304);
    expect(second.headers.etag).toBe(etag);
    expect(second.text).toBe("");
    expect(second.headers["content-length"]).toBeUndefined();
  });

  it("returns the normal response when If-None-Match does not match", async () => {
    const res = await request(createTestApp())
      .get("/resources")
      .set("If-None-Match", 'W/"not-the-current-etag"');

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.headers.etag).toBeDefined();
  });

  it("returns 304 for If-None-Match: *", async () => {
    const res = await request(createTestApp()).get("/resources").set("If-None-Match", "*");

    expect(res.status).toBe(304);
    expect(res.headers.etag).toBeDefined();
    expect(res.text).toBe("");
  });

  it("matches one ETag in a comma-separated If-None-Match list", async () => {
    const app = createTestApp();
    const first = await request(app).get("/resources");
    const etag = first.headers.etag;

    const second = await request(app)
      .get("/resources")
      .set("If-None-Match", `W/"other-1", ${etag}, W/"other-2"`);

    expect(second.status).toBe(304);
    expect(second.text).toBe("");
  });

  it("returns 200 when none of the comma-separated ETags match", async () => {
    const res = await request(createTestApp())
      .get("/resources")
      .set("If-None-Match", 'W/"other-1", W/"other-2"');

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
  });

  it("uses weak comparison so a strong form of the current ETag matches", async () => {
    const app = createTestApp();
    const first = await request(app).get("/resources");
    const strong = first.headers.etag.replace(/^W\//, "");

    const second = await request(app).get("/resources").set("If-None-Match", strong);

    expect(second.status).toBe(304);
    expect(second.text).toBe("");
  });

  it("keeps the ETag stable while the response body is unchanged", async () => {
    const app = createTestApp();
    const first = await request(app).get("/resources");
    const second = await request(app).get("/resources");

    expect(second.status).toBe(200);
    expect(second.headers.etag).toBe(first.headers.etag);
  });

  it("changes the ETag when the response body changes", async () => {
    const app = createTestApp();
    const first = await request(app).get("/resources");

    mockListCatalog.mockResolvedValue([{ id: "r3", title: "Changed", price: "3.00" }]);
    mockCountCatalog.mockResolvedValue(1);

    const second = await request(app).get("/resources");

    expect(second.status).toBe(200);
    expect(second.headers.etag).not.toBe(first.headers.etag);
  });
});
