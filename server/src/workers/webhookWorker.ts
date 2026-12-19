import { and, asc, eq, lte } from "drizzle-orm";
import { db } from "../db/client.js";
import { publishers, webhookDeliveries, type PurchaseWebhookPayload } from "../db/schema.js";
import { getLogger } from "../lib/logger.js";
import { signWebhookPayload } from "../utils/crypto.js";

export const WEBHOOK_WORKER_INTERVAL_MS = 10_000;
export const WEBHOOK_BATCH_SIZE = 25;
export const WEBHOOK_MAX_ATTEMPTS = 5;
export const WEBHOOK_BASE_BACKOFF_MS = 5_000;
export const WEBHOOK_MAX_BACKOFF_MS = 300_000;
export const WEBHOOK_REQUEST_TIMEOUT_MS = 10_000;

export type WebhookFetch = typeof fetch;

let intervalHandle: ReturnType<typeof setInterval> | null = null;
let activeTick: Promise<void> | null = null;
let stopping = false;

/**
 * Exponential backoff delay for failed webhook attempts (1-indexed).
 * Attempt 1 -> 5s, 2 -> 10s, 3 -> 20s, 4 -> 40s, capped at 5 minutes.
 */
export function computeWebhookBackoffMs(attempt: number): number {
  const exponent = Math.max(0, attempt - 1);
  return Math.min(WEBHOOK_BASE_BACKOFF_MS * 2 ** exponent, WEBHOOK_MAX_BACKOFF_MS);
}

/**
 * Enqueues a signed purchase webhook notification for the resource's publisher
 * if the publisher has a configured `webhookUrl` and `webhookSecret`.
 * Returns the created delivery row, or `null` when webhooks are not configured.
 */
export async function enqueuePurchaseWebhook(params: {
  publisherId: string;
  paymentId: string;
  resourceId: string;
  resourceTitle: string;
  payerAddress: string;
  recipientAddress: string;
  amount: string;
  paidAt: Date | string;
}) {
  const [publisher] = await db
    .select({
      id: publishers.id,
      webhookUrl: publishers.webhookUrl,
      webhookSecret: publishers.webhookSecret,
    })
    .from(publishers)
    .where(eq(publishers.id, params.publisherId));

  if (!publisher?.webhookUrl || !publisher.webhookSecret) {
    return null;
  }

  const paidAtIso =
    params.paidAt instanceof Date ? params.paidAt.toISOString() : String(params.paidAt);

  const payload: PurchaseWebhookPayload = {
    event: "purchase.completed",
    paymentId: params.paymentId,
    resourceId: params.resourceId,
    resourceTitle: params.resourceTitle,
    payerAddress: params.payerAddress,
    recipientAddress: params.recipientAddress,
    amount: params.amount,
    currency: "USDC",
    paidAt: paidAtIso,
  };

  const [delivery] = await db
    .insert(webhookDeliveries)
    .values({
      publisherId: publisher.id,
      paymentId: params.paymentId,
      resourceId: params.resourceId,
      webhookUrl: publisher.webhookUrl,
      payload,
      status: "pending",
      attempts: 0,
      nextAttemptAt: new Date(),
    })
    .returning();

  return delivery ?? null;
}

export interface PendingWebhookRow {
  delivery: typeof webhookDeliveries.$inferSelect;
  webhookSecret: string | null;
}

/**
 * Attempts delivery of a single pending webhook row, signing the JSON payload
 * with the publisher's per-publisher HMAC secret and updating delivery status
 * or scheduling an exponential-backoff retry on failure.
 */
export async function deliverWebhookRow(
  row: PendingWebhookRow,
  options: { fetchImpl?: WebhookFetch; now?: () => Date } = {},
): Promise<"delivered" | "retried" | "failed"> {
  const { delivery, webhookSecret } = row;
  const log = getLogger().child({
    deliveryId: delivery.id,
    publisherId: delivery.publisherId,
    paymentId: delivery.paymentId,
  });
  const nowFn = options.now ?? (() => new Date());
  const fetchImpl = options.fetchImpl ?? fetch;

  if (!webhookSecret) {
    await db
      .update(webhookDeliveries)
      .set({
        status: "failed",
        lastError: "Publisher webhook secret is missing",
      })
      .where(eq(webhookDeliveries.id, delivery.id));
    log.warn({ event: "webhook_missing_secret" }, "webhook delivery failed: missing secret");
    return "failed";
  }

  const nextAttempt = delivery.attempts + 1;
  const rawBody = JSON.stringify(delivery.payload);
  const now = nowFn();
  const { timestamp, signature } = signWebhookPayload(
    rawBody,
    webhookSecret,
    Math.floor(now.getTime() / 1000),
  );

  let errorMessage: string | null = null;
  try {
    const response = await fetchImpl(delivery.webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-MindVault-Event": delivery.payload.event,
        "X-MindVault-Delivery": delivery.id,
        "X-MindVault-Timestamp": timestamp,
        "X-MindVault-Signature": signature,
      },
      body: rawBody,
      signal: AbortSignal.timeout(WEBHOOK_REQUEST_TIMEOUT_MS),
    });

    if (response.ok) {
      await db
        .update(webhookDeliveries)
        .set({
          status: "delivered",
          attempts: nextAttempt,
          lastError: null,
          deliveredAt: nowFn(),
        })
        .where(eq(webhookDeliveries.id, delivery.id));
      log.info(
        { event: "webhook_delivered", status: response.status, attempt: nextAttempt },
        "purchase webhook delivered",
      );
      return "delivered";
    }

    errorMessage = `HTTP ${response.status} ${response.statusText}`.trim();
  } catch (err: any) {
    errorMessage = err?.message ?? String(err);
  }

  if (nextAttempt >= WEBHOOK_MAX_ATTEMPTS) {
    await db
      .update(webhookDeliveries)
      .set({
        status: "failed",
        attempts: nextAttempt,
        lastError: errorMessage,
      })
      .where(eq(webhookDeliveries.id, delivery.id));
    log.warn(
      { event: "webhook_exhausted", attempts: nextAttempt, error: errorMessage },
      "webhook delivery exhausted max retry attempts",
    );
    return "failed";
  }

  const backoffMs = computeWebhookBackoffMs(nextAttempt);
  const nextAttemptAt = new Date(nowFn().getTime() + backoffMs);
  await db
    .update(webhookDeliveries)
    .set({
      status: "pending",
      attempts: nextAttempt,
      nextAttemptAt,
      lastError: errorMessage,
    })
    .where(eq(webhookDeliveries.id, delivery.id));
  log.warn(
    {
      event: "webhook_retry_scheduled",
      attempt: nextAttempt,
      backoffMs,
      error: errorMessage,
    },
    "webhook delivery failed; scheduled retry with backoff",
  );
  return "retried";
}

/**
 * Processes due pending webhook deliveries in FIFO `nextAttemptAt` order.
 */
export async function processPendingWebhooks(
  options: { fetchImpl?: WebhookFetch; now?: () => Date } = {},
): Promise<number> {
  const nowFn = options.now ?? (() => new Date());
  const due = await db
    .select({
      delivery: webhookDeliveries,
      webhookSecret: publishers.webhookSecret,
    })
    .from(webhookDeliveries)
    .innerJoin(publishers, eq(webhookDeliveries.publisherId, publishers.id))
    .where(
      and(eq(webhookDeliveries.status, "pending"), lte(webhookDeliveries.nextAttemptAt, nowFn())),
    )
    .orderBy(asc(webhookDeliveries.nextAttemptAt))
    .limit(WEBHOOK_BATCH_SIZE);

  let processed = 0;
  for (const row of due) {
    if (stopping) break;
    await deliverWebhookRow(row, options);
    processed += 1;
  }
  return processed;
}

function runTick(): Promise<void> {
  if (stopping || activeTick) return activeTick ?? Promise.resolve();
  const promise = processPendingWebhooks()
    .then(() => undefined)
    .catch((err) => {
      getLogger().error({ event: "webhook_worker_tick_error", err }, "webhook worker tick failed");
    })
    .finally(() => {
      if (activeTick === promise) {
        activeTick = null;
      }
    });
  activeTick = promise;
  return promise;
}

export function startWebhookWorker(): void {
  if (intervalHandle) return;
  stopping = false;
  getLogger().info(
    { event: "webhook_worker_start", intervalMs: WEBHOOK_WORKER_INTERVAL_MS },
    "starting purchase webhook worker",
  );

  void runTick();
  intervalHandle = setInterval(() => {
    void runTick();
  }, WEBHOOK_WORKER_INTERVAL_MS);
}

export async function stopWebhookWorker(): Promise<void> {
  stopping = true;
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
  const pending = activeTick;
  if (pending) {
    await pending;
  }
  stopping = false;
}
