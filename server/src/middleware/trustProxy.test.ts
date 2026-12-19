import { describe, it, expect, vi } from "vitest";
import express from "express";
import request from "supertest";
import { createIpRateLimiter } from "./rateLimit.js";
import { MemorySlidingWindowStore } from "../lib/rateLimit/stores.js";
import { trustProxySchema } from "../lib/trustProxy.js";

vi.mock("../lib/metrics.js", () => ({
  rateLimitCounter: { inc: vi.fn() },
}));

vi.mock("../lib/logger.js", () => ({
  getLogger: () => ({
    warn: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
  }),
}));

function buildApp(trustProxy: boolean | number, max = 1) {
  const app = express();
  app.set("trust proxy", trustProxy);
  const store = new MemorySlidingWindowStore();
  app.use(createIpRateLimiter(store, "test", max, 60_000));
  app.get("/ping", (req, res) => {
    res.json({ ip: req.ip });
  });
  return app;
}

describe("Express trust proxy + IP rate limiting (#1405)", () => {
  it("ignores X-Forwarded-For when trust proxy is false (default)", async () => {
    const app = buildApp(false, 1);

    const first = await request(app).get("/ping").set("X-Forwarded-For", "203.0.113.10");
    expect(first.status).toBe(200);
    expect(first.body.ip).not.toBe("203.0.113.10");

    // Different spoofed header still shares the socket IP bucket and is rate-limited
    const second = await request(app).get("/ping").set("X-Forwarded-For", "203.0.113.11");
    expect(second.status).toBe(429);
  });

  it("keys rate limit buckets on forwarded client IP when trust proxy is set to 1 hop", async () => {
    const app = buildApp(1, 1);

    const clientA1 = await request(app).get("/ping").set("X-Forwarded-For", "203.0.113.10");
    expect(clientA1.status).toBe(200);
    expect(clientA1.body.ip).toBe("203.0.113.10");

    // A second client behind the same proxy gets its own rate-limit bucket
    const clientB1 = await request(app).get("/ping").set("X-Forwarded-For", "203.0.113.11");
    expect(clientB1.status).toBe(200);
    expect(clientB1.body.ip).toBe("203.0.113.11");

    // Repeat request from client A hits its own limit
    const clientA2 = await request(app).get("/ping").set("X-Forwarded-For", "203.0.113.10");
    expect(clientA2.status).toBe(429);
  });

  it("selects the client IP at the configured proxy hop depth", async () => {
    const app = buildApp(2, 2);

    const res = await request(app)
      .get("/ping")
      .set("X-Forwarded-For", "198.51.100.5, 203.0.113.42, 10.0.0.1");

    expect(res.status).toBe(200);
    expect(res.body.ip).toBe("203.0.113.42");
  });

  it("parses TRUST_PROXY env values safely via trustProxySchema", () => {
    expect(trustProxySchema.parse(undefined)).toBe(false);
    expect(trustProxySchema.parse("")).toBe(false);
    expect(trustProxySchema.parse("false")).toBe(false);
    expect(trustProxySchema.parse("0")).toBe(false);
    expect(trustProxySchema.parse("1")).toBe(1);
    expect(trustProxySchema.parse("2")).toBe(2);
    expect(trustProxySchema.safeParse("-1").success).toBe(false);
    expect(trustProxySchema.safeParse("abc").success).toBe(false);
  });
});
