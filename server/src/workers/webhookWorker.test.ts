import { describe, it, expect, beforeEach, vi } from "vitest";
import { signWebhookPayload, verifyWebhookSignature } from "../utils/crypto.js";

const { PUBLISHERS_MARKER, WEBHOOK_DELIVERIES_MARKER } = vi.hoisted(() => ({
  PUBLISHERS_MARKER: { __table: "publishers" },
  WEBHOOK_DELIVERIES_MARKER: { __table: "webhook_deliveries" },
}));

vi.mock("../db/schema.js", () => ({
  publishers: PUBLISHERS_MARKER,
  webhookDeliveries: WEBHOOK_DELIVERIES_MARKER,
}));

let publisherSelectRows: any[] = [];
let dueDeliveryRows: any[] = [];
const insertedValues: any[] = [];
const updatedSets: any[] = [];

vi.mock("../db/client.js", () => ({
  db: {
    select: () => ({
      from: (table: unknown) => {
        if (table === PUBLISHERS_MARKER) {
          return {
            where: () => Promise.resolve(publisherSelectRows),
          };
        }
        if (table === WEBHOOK_DELIVERIES_MARKER) {
          return {
            innerJoin: () => ({
              where: () => ({
                orderBy: () => ({
                  limit: () => Promise.resolve(dueDeliveryRows),
                }),
              }),
            }),
          };
        }
        throw new Error("unexpected table in select()");
      },
    }),
    insert: () => ({
      values: (vals: any) => {
        insertedValues.push(vals);
        return {
          returning: () => Promise.resolve([{ id: "wh-del-1", ...vals }]),
        };
      },
    }),
    update: () => ({
      set: (vals: any) => {
        updatedSets.push(vals);
        return {
          where: () => Promise.resolve(),
        };
      },
    }),
  },
}));

vi.mock("../lib/logger.js", () => ({
  getLogger: () => {
    const logger = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      child: () => logger,
    };
    return logger;
  },
}));

import {
  computeWebhookBackoffMs,
  deliverWebhookRow,
  enqueuePurchaseWebhook,
  processPendingWebhooks,
  WEBHOOK_BASE_BACKOFF_MS,
  WEBHOOK_MAX_ATTEMPTS,
  WEBHOOK_MAX_BACKOFF_MS,
} from "./webhookWorker.js";

describe("webhook HMAC signing and verification (#1387)", () => {
  it("signs a JSON body with per-publisher secret and verifies in constant time", () => {
    const body = JSON.stringify({
      event: "purchase.completed",
      paymentId: "pay-1",
      amount: "5.00",
    });
    const secret = "whsec_test_publisher_secret_123";
    const { timestamp, signature } = signWebhookPayload(body, secret, 1_700_000_000);

    expect(timestamp).toBe("1700000000");
    expect(signature).toMatch(/^t=1700000000,v1=[0-9a-f]{64}$/);
    expect(verifyWebhookSignature(body, signature, secret)).toBe(true);
    expect(verifyWebhookSignature(body, signature, "whsec_wrong_secret")).toBe(false);
    expect(verifyWebhookSignature(`${body} `, signature, secret)).toBe(false);
    expect(verifyWebhookSignature(body, "malformed-header", secret)).toBe(false);
  });

  it("computes exponential backoff capped at WEBHOOK_MAX_BACKOFF_MS", () => {
    expect(computeWebhookBackoffMs(1)).toBe(WEBHOOK_BASE_BACKOFF_MS);
    expect(computeWebhookBackoffMs(2)).toBe(WEBHOOK_BASE_BACKOFF_MS * 2);
    expect(computeWebhookBackoffMs(3)).toBe(WEBHOOK_BASE_BACKOFF_MS * 4);
    expect(computeWebhookBackoffMs(20)).toBe(WEBHOOK_MAX_BACKOFF_MS);
  });
});

describe("enqueuePurchaseWebhook (#1387)", () => {
  beforeEach(() => {
    publisherSelectRows = [];
    insertedValues.length = 0;
  });

  it("skips enqueueing when the publisher has no webhookUrl configured", async () => {
    publisherSelectRows = [{ id: "pub-1", webhookUrl: null, webhookSecret: null }];

    const result = await enqueuePurchaseWebhook({
      publisherId: "pub-1",
      paymentId: "pay-1",
      resourceId: "res-1",
      resourceTitle: "Guide",
      payerAddress: "GBUYER",
      recipientAddress: "GALICE",
      amount: "5.00",
      paidAt: new Date("2026-03-01T00:00:00.000Z"),
    });

    expect(result).toBeNull();
    expect(insertedValues).toHaveLength(0);
  });

  it("enqueues a pending delivery with structured purchase payload when configured", async () => {
    publisherSelectRows = [
      {
        id: "pub-1",
        webhookUrl: "https://creator.example.com/hooks/mindvault",
        webhookSecret: "whsec_abc",
      },
    ];

    const result = await enqueuePurchaseWebhook({
      publisherId: "pub-1",
      paymentId: "pay-1",
      resourceId: "res-1",
      resourceTitle: "Guide",
      payerAddress: "GBUYER",
      recipientAddress: "GALICE",
      amount: "5.00",
      paidAt: new Date("2026-03-01T00:00:00.000Z"),
    });

    expect(result).not.toBeNull();
    expect(insertedValues).toHaveLength(1);
    expect(insertedValues[0]).toMatchObject({
      publisherId: "pub-1",
      paymentId: "pay-1",
      resourceId: "res-1",
      webhookUrl: "https://creator.example.com/hooks/mindvault",
      status: "pending",
      attempts: 0,
      payload: {
        event: "purchase.completed",
        paymentId: "pay-1",
        resourceId: "res-1",
        resourceTitle: "Guide",
        payerAddress: "GBUYER",
        recipientAddress: "GALICE",
        amount: "5.00",
        currency: "USDC",
        paidAt: "2026-03-01T00:00:00.000Z",
      },
    });
  });
});

describe("deliverWebhookRow and processPendingWebhooks (#1387)", () => {
  const baseDelivery = {
    id: "wh-del-1",
    publisherId: "pub-1",
    paymentId: "pay-1",
    resourceId: "res-1",
    webhookUrl: "https://creator.example.com/hooks/mindvault",
    payload: {
      event: "purchase.completed" as const,
      paymentId: "pay-1",
      resourceId: "res-1",
      resourceTitle: "Guide",
      payerAddress: "GBUYER",
      recipientAddress: "GALICE",
      amount: "5.00",
      currency: "USDC" as const,
      paidAt: "2026-03-01T00:00:00.000Z",
    },
    status: "pending" as const,
    attempts: 0,
    nextAttemptAt: new Date("2026-03-01T00:00:00.000Z"),
    lastError: null,
    deliveredAt: null,
    createdAt: new Date("2026-03-01T00:00:00.000Z"),
  };

  beforeEach(() => {
    dueDeliveryRows = [];
    updatedSets.length = 0;
  });

  it("POSTs a validly HMAC-signed JSON payload and marks delivered on 2xx", async () => {
    const secret = "whsec_creator_secret";
    const fixedNow = new Date("2026-03-01T00:01:00.000Z");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, statusText: "OK" });

    dueDeliveryRows = [{ delivery: baseDelivery, webhookSecret: secret }];
    const count = await processPendingWebhooks({
      fetchImpl: fetchMock as unknown as typeof fetch,
      now: () => fixedNow,
    });

    expect(count).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://creator.example.com/hooks/mindvault");
    expect(init.method).toBe("POST");
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(init.headers["X-MindVault-Event"]).toBe("purchase.completed");
    expect(init.headers["X-MindVault-Delivery"]).toBe("wh-del-1");
    expect(verifyWebhookSignature(init.body, init.headers["X-MindVault-Signature"], secret)).toBe(
      true,
    );

    expect(updatedSets).toHaveLength(1);
    expect(updatedSets[0]).toMatchObject({
      status: "delivered",
      attempts: 1,
      lastError: null,
      deliveredAt: fixedNow,
    });
  });

  it("retries with exponential backoff on HTTP 5xx or network errors", async () => {
    const fixedNow = new Date("2026-03-01T00:01:00.000Z");
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: false, status: 503, statusText: "Service Unavailable" });

    const outcome = await deliverWebhookRow(
      { delivery: { ...baseDelivery, attempts: 1 }, webhookSecret: "whsec_secret" },
      { fetchImpl: fetchMock as unknown as typeof fetch, now: () => fixedNow },
    );

    expect(outcome).toBe("retried");
    expect(updatedSets[0]).toMatchObject({
      status: "pending",
      attempts: 2,
      lastError: "HTTP 503 Service Unavailable",
      nextAttemptAt: new Date(fixedNow.getTime() + computeWebhookBackoffMs(2)),
    });
  });

  it("marks delivery failed once WEBHOOK_MAX_ATTEMPTS is exhausted", async () => {
    const fixedNow = new Date("2026-03-01T00:01:00.000Z");
    const fetchMock = vi.fn().mockRejectedValue(new Error("connect ECONNREFUSED"));

    const outcome = await deliverWebhookRow(
      {
        delivery: { ...baseDelivery, attempts: WEBHOOK_MAX_ATTEMPTS - 1 },
        webhookSecret: "whsec_secret",
      },
      { fetchImpl: fetchMock as unknown as typeof fetch, now: () => fixedNow },
    );

    expect(outcome).toBe("failed");
    expect(updatedSets[0]).toMatchObject({
      status: "failed",
      attempts: WEBHOOK_MAX_ATTEMPTS,
      lastError: "connect ECONNREFUSED",
    });
  });
});
