import { describe, it, expect, beforeEach, vi } from "vitest";
import express from "express";
import request from "supertest";

let resourceRows: Array<{ tags: string[] }>;
let selectCalls = 0;

vi.mock("../db/client.js", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => {
          selectCalls += 1;
          return Promise.resolve(resourceRows);
        },
      }),
    }),
  },
}));

import tagsRouter from "./tags.js";

function createTestApp() {
  const app = express();
  app.use(tagsRouter);
  return app;
}

describe("GET /tags/top (#1379)", () => {
  beforeEach(() => {
    selectCalls = 0;
    resourceRows = [
      { tags: ["ai", "data"] },
      { tags: ["ai", "music"] },
      { tags: ["ai", "ai", "data"] },
      { tags: [] },
    ];
  });

  it("returns tags sorted by count desc, then name asc, counting a tag once per resource", async () => {
    const res = await request(createTestApp()).get("/tags/top?limit=3");

    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      { tag: "ai", count: 3 },
      { tag: "data", count: 2 },
      { tag: "music", count: 1 },
    ]);
  });

  it("serves repeat requests from cache without hitting the database again", async () => {
    const app = createTestApp();
    await request(app).get("/tags/top?limit=4");
    const res = await request(app).get("/tags/top?limit=4");

    expect(res.status).toBe(200);
    expect(selectCalls).toBe(1);
  });

  it("caps limit at 50", async () => {
    resourceRows = Array.from({ length: 60 }, (_, i) => ({ tags: [`tag-${i}`] }));

    const res = await request(createTestApp()).get("/tags/top?limit=500");

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(50);
  });

  it("rejects a non-integer limit", async () => {
    const res = await request(createTestApp()).get("/tags/top?limit=abc");

    expect(res.status).toBe(400);
    expect(res.body.error).toContain("limit");
  });

  it("rejects a zero limit", async () => {
    const res = await request(createTestApp()).get("/tags/top?limit=0");

    expect(res.status).toBe(400);
  });
});
