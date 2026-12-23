import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const { mockGetTopTags } = vi.hoisted(() => ({
  mockGetTopTags: vi.fn(),
}));

vi.mock("../services/registryClient.js", () => ({
  getTopTags: mockGetTopTags,
}));

vi.mock("../lib/logger.js", () => ({
  getLogger: () => ({
    error: vi.fn(),
  }),
}));

import tagsRouter, { clearTopTagsCache } from "./tags.js";

function createTestApp() {
  const app = express();
  app.use(tagsRouter);
  return app;
}

describe("GET /tags/top — popular tags (#1379)", () => {
  beforeEach(() => {
    mockGetTopTags.mockReset();
    clearTopTagsCache();
  });

  it("returns top tags with the default limit", async () => {
    mockGetTopTags.mockResolvedValue([
      { tag: "dataset", count: 12 },
      { tag: "api", count: 7 },
    ]);

    const res = await request(createTestApp()).get("/tags/top");

    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      { tag: "dataset", count: 12 },
      { tag: "api", count: 7 },
    ]);
    expect(mockGetTopTags).toHaveBeenCalledWith(10);
    expect(res.headers["cache-control"]).toBe("public, max-age=60");
  });

  it("passes an explicit limit through", async () => {
    mockGetTopTags.mockResolvedValue([{ tag: "dataset", count: 12 }]);

    const res = await request(createTestApp()).get("/tags/top?limit=3");

    expect(res.status).toBe(200);
    expect(mockGetTopTags).toHaveBeenCalledWith(3);
  });

  it("caps the limit at 20", async () => {
    mockGetTopTags.mockResolvedValue([]);

    const res = await request(createTestApp()).get("/tags/top?limit=500");

    expect(res.status).toBe(200);
    expect(mockGetTopTags).toHaveBeenCalledWith(20);
  });

  it("rejects a non-numeric limit", async () => {
    const res = await request(createTestApp()).get("/tags/top?limit=abc");

    expect(res.status).toBe(400);
    expect(mockGetTopTags).not.toHaveBeenCalled();
  });

  it("rejects a zero limit", async () => {
    const res = await request(createTestApp()).get("/tags/top?limit=0");

    expect(res.status).toBe(400);
    expect(mockGetTopTags).not.toHaveBeenCalled();
  });

  it("serves repeat requests from cache", async () => {
    mockGetTopTags.mockResolvedValue([{ tag: "dataset", count: 12 }]);
    const app = createTestApp();

    const first = await request(app).get("/tags/top?limit=5");
    const second = await request(app).get("/tags/top?limit=5");

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(mockGetTopTags).toHaveBeenCalledTimes(1);
  });

  it("returns 503 when the registry read fails", async () => {
    mockGetTopTags.mockRejectedValue(new Error("RPC connection failed"));

    const res = await request(createTestApp()).get("/tags/top");

    expect(res.status).toBe(503);
    expect(res.body.error).toBe("registry_unavailable");
  });
});
