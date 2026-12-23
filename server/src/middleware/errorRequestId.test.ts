import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { requestContextMiddleware } from "./requestContext.js";
import { getRequestId } from "../lib/logger.js";

describe("error responses include request id", () => {
  it("includes requestId in JSON error body", async () => {
    const app = express();
    app.use(requestContextMiddleware);
    app.get("/boom", () => {
      throw new Error("boom");
    });
    app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      const requestId = getRequestId();
      res.status(500).json({ error: "Internal server error", ...(requestId ? { requestId } : {}) });
    });

    const res = await request(app).get("/boom").set("x-request-id", "req-err-1");
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "Internal server error", requestId: "req-err-1" });
  });
});
