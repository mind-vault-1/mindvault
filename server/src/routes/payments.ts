import { Router, type Router as RouterType } from "express";
import { and, desc, eq, lt, or } from "drizzle-orm";
import { db } from "../db/client.js";
import { payments } from "../db/schema.js";
import { buyerPaymentsQuerySchema, PAYMENTS_DEFAULT_LIMIT } from "../schemas/requests.js";

const router: RouterType = Router();

const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;

export interface PaymentCursor {
  paidAt: Date;
  id: string;
}

export function encodePaymentCursor(paidAt: Date, id: string): string {
  const payload = JSON.stringify({ paidAt: paidAt.toISOString(), id });
  return Buffer.from(payload, "utf8").toString("base64url");
}

export function decodePaymentCursor(raw: string): PaymentCursor | null {
  if (!BASE64URL_RE.test(raw)) return null;

  let decoded: string;
  try {
    const buf = Buffer.from(raw, "base64url");
    if (buf.toString("base64url") !== raw) return null;
    decoded = buf.toString("utf8");
  } catch {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(decoded);
  } catch {
    return null;
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;

  const keys = Object.keys(parsed);
  if (keys.length !== 2 || !keys.includes("paidAt") || !keys.includes("id")) return null;

  const { paidAt, id } = parsed as { paidAt: unknown; id: unknown };
  if (typeof id !== "string" || id.length === 0) return null;
  if (typeof paidAt !== "string" || !ISO_UTC_RE.test(paidAt)) return null;

  const date = new Date(paidAt);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 19) !== paidAt.slice(0, 19)) {
    return null;
  }

  return { paidAt: date, id };
}

// GET /payments/:id/receipt — payment receipt endpoint
router.get("/payments/:id/receipt", async (req, res) => {
  const id = req.params.id as string;
  const payment = await db
    .select({
      id: payments.id,
      resourceId: payments.resourceId,
      amount: payments.amount,
      payerAddress: payments.payerAddress,
      recipientAddress: payments.recipientAddress,
      paidAt: payments.paidAt,
    })
    .from(payments)
    .where(eq(payments.id, id))
    .then((rows) => rows[0] ?? null);

  if (!payment) {
    res.status(404).json({ error: "Receipt not found" });
    return;
  }

  res.json(payment);
});

// GET /buyers/:address/payments — paginated buyer payment history
router.get("/buyers/:address/payments", async (req, res) => {
  const parsed = buyerPaymentsQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid query params" });
    return;
  }

  const limit = parsed.data.limit ?? PAYMENTS_DEFAULT_LIMIT;
  let cursor: PaymentCursor | null = null;
  if (parsed.data.cursor !== undefined) {
    cursor = decodePaymentCursor(parsed.data.cursor);
    if (!cursor) {
      res.status(400).json({ error: "Invalid cursor" });
      return;
    }
  }

  const address = req.params.address as string;
  const whereClause = cursor
    ? and(
        eq(payments.payerAddress, address),
        or(
          lt(payments.paidAt, cursor.paidAt),
          and(eq(payments.paidAt, cursor.paidAt), lt(payments.id, cursor.id)),
        ),
      )
    : eq(payments.payerAddress, address);

  const rows = await db
    .select({
      id: payments.id,
      resourceId: payments.resourceId,
      amount: payments.amount,
      payerAddress: payments.payerAddress,
      recipientAddress: payments.recipientAddress,
      paidAt: payments.paidAt,
    })
    .from(payments)
    .where(whereClause)
    .orderBy(desc(payments.paidAt), desc(payments.id))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];
  const nextCursor = hasMore && last ? encodePaymentCursor(last.paidAt, last.id) : null;

  res.json({ payments: page, nextCursor });
});

export default router;
