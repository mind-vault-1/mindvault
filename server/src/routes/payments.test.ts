import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

type PaymentRow = {
  id: string;
  resourceId: string;
  amount: string;
  payerAddress: string;
  recipientAddress: string;
  paidAt: Date;
};

type Expr =
  | { op: "eq"; field: keyof PaymentRow; value: unknown }
  | { op: "lt"; field: keyof PaymentRow; value: unknown }
  | { op: "and"; exprs: Expr[] }
  | { op: "or"; exprs: Expr[] };

type OrderSpec = { dir: "desc"; field: keyof PaymentRow };

const { mockPaymentsTable, mockDbSelect, state } = vi.hoisted(() => {
  const mockPaymentsTable = {
    id: "id" as const,
    resourceId: "resourceId" as const,
    amount: "amount" as const,
    payerAddress: "payerAddress" as const,
    recipientAddress: "recipientAddress" as const,
    paidAt: "paidAt" as const,
  };

  const state = {
    rows: [] as PaymentRow[],
    lastWhere: undefined as Expr | undefined,
    lastOrderBy: [] as OrderSpec[],
    lastLimit: undefined as number | undefined,
    selectCalls: 0,
  };

  const evalExpr = (row: PaymentRow, expr: Expr): boolean => {
    switch (expr.op) {
      case "eq": {
        const left = row[expr.field];
        const right = expr.value;
        if (left instanceof Date && right instanceof Date) {
          return left.getTime() === right.getTime();
        }
        return left === right;
      }
      case "lt": {
        const left = row[expr.field];
        const right = expr.value;
        if (left instanceof Date && right instanceof Date) {
          return left.getTime() < right.getTime();
        }
        return String(left) < String(right);
      }
      case "and":
        return expr.exprs.every((child) => evalExpr(row, child));
      case "or":
        return expr.exprs.some((child) => evalExpr(row, child));
    }
  };

  const applyOrder = (rows: PaymentRow[], specs: OrderSpec[]): PaymentRow[] => {
    return [...rows].sort((a, b) => {
      for (const spec of specs) {
        const av = a[spec.field];
        const bv = b[spec.field];
        let cmp = 0;
        if (av instanceof Date && bv instanceof Date) {
          cmp = av.getTime() - bv.getTime();
        } else {
          cmp = String(av).localeCompare(String(bv));
        }
        if (cmp !== 0) return -cmp;
      }
      return 0;
    });
  };

  const mockDbSelect = vi.fn(() => {
    state.selectCalls += 1;
    return {
      from: (table: unknown) => {
        if (table !== mockPaymentsTable) {
          throw new Error("unexpected table in select().from()");
        }
        return {
          where: (expr: Expr) => {
            state.lastWhere = expr;
            const filtered = state.rows.filter((r) => evalExpr(r, expr));
            const result = Promise.resolve(filtered) as Promise<PaymentRow[]> & {
              orderBy: (...specs: OrderSpec[]) => {
                limit: (n: number) => Promise<PaymentRow[]>;
              };
            };
            result.orderBy = (...specs: OrderSpec[]) => {
              state.lastOrderBy = specs;
              const ordered = applyOrder(filtered, specs);
              return {
                limit: (n: number) => {
                  state.lastLimit = n;
                  return Promise.resolve(ordered.slice(0, n));
                },
              };
            };
            return result;
          },
        };
      },
    };
  });

  return { mockPaymentsTable, mockDbSelect, state };
});

vi.mock("drizzle-orm", () => ({
  eq: (field: keyof PaymentRow, value: unknown): Expr => ({ op: "eq", field, value }),
  lt: (field: keyof PaymentRow, value: unknown): Expr => ({ op: "lt", field, value }),
  and: (...exprs: (Expr | undefined)[]): Expr => ({
    op: "and",
    exprs: exprs.filter((e): e is Expr => Boolean(e)),
  }),
  or: (...exprs: (Expr | undefined)[]): Expr => ({
    op: "or",
    exprs: exprs.filter((e): e is Expr => Boolean(e)),
  }),
  desc: (field: keyof PaymentRow): OrderSpec => ({ dir: "desc", field }),
}));

vi.mock("../db/schema.js", () => ({
  payments: mockPaymentsTable,
}));

vi.mock("../db/client.js", () => ({
  db: {
    select: mockDbSelect,
  },
}));

import paymentsRouter, { decodePaymentCursor, encodePaymentCursor } from "./payments.js";

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use(paymentsRouter);
  return app;
}

function makePayment(overrides: Partial<PaymentRow> & { id: string; paidAt: string }): PaymentRow {
  return {
    id: overrides.id,
    resourceId: overrides.resourceId ?? `res-${overrides.id}`,
    amount: overrides.amount ?? "1.00",
    payerAddress: overrides.payerAddress ?? "GBUYER_A",
    recipientAddress: overrides.recipientAddress ?? "GCREATOR",
    paidAt: new Date(overrides.paidAt),
  };
}

describe("payment cursor helpers", () => {
  it("round-trips a Date and id", () => {
    const date = new Date("2026-06-15T12:34:56.789Z");
    const encoded = encodePaymentCursor(date, "pay_abc123");
    const decoded = decodePaymentCursor(encoded);

    expect(decoded).toEqual({ paidAt: date, id: "pay_abc123" });
  });

  it.each([
    ["empty string", ""],
    ["non-base64url chars", "not+valid/base64="],
    ["invalid JSON", Buffer.from("{bad", "utf8").toString("base64url")],
    ["JSON array", Buffer.from("[]", "utf8").toString("base64url")],
    ["JSON null", Buffer.from("null", "utf8").toString("base64url")],
    [
      "missing id",
      Buffer.from(JSON.stringify({ paidAt: "2026-01-01T00:00:00.000Z" })).toString("base64url"),
    ],
    [
      "empty id",
      Buffer.from(JSON.stringify({ paidAt: "2026-01-01T00:00:00.000Z", id: "" })).toString(
        "base64url",
      ),
    ],
    ["missing paidAt", Buffer.from(JSON.stringify({ id: "p1" })).toString("base64url")],
    [
      "non-ISO paidAt",
      Buffer.from(JSON.stringify({ paidAt: "2026-01-01", id: "p1" })).toString("base64url"),
    ],
    [
      "invalid calendar date",
      Buffer.from(JSON.stringify({ paidAt: "2026-02-31T00:00:00.000Z", id: "p1" })).toString(
        "base64url",
      ),
    ],
    [
      "extra property",
      Buffer.from(
        JSON.stringify({ paidAt: "2026-01-01T00:00:00.000Z", id: "p1", extra: true }),
      ).toString("base64url"),
    ],
  ])("returns null for invalid cursor: %s", (_label, raw) => {
    expect(decodePaymentCursor(raw)).toBeNull();
  });
});

describe("GET /payments/:id/receipt", () => {
  beforeEach(() => {
    state.rows = [];
    state.selectCalls = 0;
  });

  it("returns the payment receipt when found", async () => {
    state.rows = [makePayment({ id: "pay-1", paidAt: "2026-01-01T00:00:00.000Z" })];

    const res = await request(createTestApp()).get("/payments/pay-1/receipt");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: "pay-1",
      resourceId: "res-pay-1",
      amount: "1.00",
      payerAddress: "GBUYER_A",
      recipientAddress: "GCREATOR",
      paidAt: "2026-01-01T00:00:00.000Z",
    });
  });

  it("returns 404 when not found", async () => {
    const res = await request(createTestApp()).get("/payments/missing/receipt");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Receipt not found" });
  });
});

describe("GET /buyers/:address/payments — pagination (#1385)", () => {
  beforeEach(() => {
    state.rows = [];
    state.lastWhere = undefined;
    state.lastOrderBy = [];
    state.lastLimit = undefined;
    state.selectCalls = 0;
  });

  it("returns an empty page with nextCursor: null when the buyer has no payments", async () => {
    const res = await request(createTestApp()).get("/buyers/GBUYER_EMPTY/payments");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ payments: [], nextCursor: null });
    expect(state.lastLimit).toBe(21);
    expect(state.lastOrderBy).toEqual([
      { dir: "desc", field: "paidAt" },
      { dir: "desc", field: "id" },
    ]);
  });

  it("defaults to limit=20 and returns nextCursor when more rows exist", async () => {
    state.rows = Array.from({ length: 25 }, (_, i) => {
      const minute = String(i).padStart(2, "0");
      return makePayment({
        id: `pay-${minute}`,
        paidAt: `2026-01-01T00:${minute}:00.000Z`,
      });
    });

    const res = await request(createTestApp()).get("/buyers/GBUYER_A/payments");

    expect(res.status).toBe(200);
    expect(state.lastLimit).toBe(21);
    expect(res.body.payments).toHaveLength(20);
    expect(res.body.payments[0].id).toBe("pay-24");
    expect(res.body.payments[19].id).toBe("pay-05");
    expect(res.body.nextCursor).toBe(
      encodePaymentCursor(new Date("2026-01-01T00:05:00.000Z"), "pay-05"),
    );
  });

  it("returns nextCursor: null when total rows equal limit", async () => {
    state.rows = [
      makePayment({ id: "pay-1", paidAt: "2026-01-01T00:01:00.000Z" }),
      makePayment({ id: "pay-2", paidAt: "2026-01-01T00:02:00.000Z" }),
    ];

    const res = await request(createTestApp())
      .get("/buyers/GBUYER_A/payments")
      .query({ limit: "2" });

    expect(res.status).toBe(200);
    expect(res.body.payments.map((p: { id: string }) => p.id)).toEqual(["pay-2", "pay-1"]);
    expect(res.body.nextCursor).toBeNull();
  });

  it("paginates cleanly across equal paidAt timestamps using id as tie-breaker", async () => {
    const sharedTime = "2026-05-01T10:00:00.000Z";
    state.rows = [
      makePayment({ id: "pay-d", paidAt: sharedTime }),
      makePayment({ id: "pay-b", paidAt: sharedTime }),
      makePayment({ id: "pay-c", paidAt: sharedTime }),
      makePayment({ id: "pay-a", paidAt: sharedTime }),
      makePayment({ id: "pay-0", paidAt: "2026-04-30T10:00:00.000Z" }),
    ];

    const app = createTestApp();

    const page1 = await request(app).get("/buyers/GBUYER_A/payments").query({ limit: "2" });
    expect(page1.status).toBe(200);
    expect(page1.body.payments.map((p: { id: string }) => p.id)).toEqual(["pay-d", "pay-c"]);
    expect(page1.body.nextCursor).toBeTruthy();

    const page2 = await request(app)
      .get("/buyers/GBUYER_A/payments")
      .query({ limit: "2", cursor: page1.body.nextCursor });
    expect(page2.status).toBe(200);
    expect(page2.body.payments.map((p: { id: string }) => p.id)).toEqual(["pay-b", "pay-a"]);
    expect(page2.body.nextCursor).toBeTruthy();

    const page3 = await request(app)
      .get("/buyers/GBUYER_A/payments")
      .query({ limit: "2", cursor: page2.body.nextCursor });
    expect(page3.status).toBe(200);
    expect(page3.body.payments.map((p: { id: string }) => p.id)).toEqual(["pay-0"]);
    expect(page3.body.nextCursor).toBeNull();
  });

  it("isolates results to the requested buyer across cursor pages", async () => {
    state.rows = [
      makePayment({ id: "a-3", payerAddress: "GBUYER_A", paidAt: "2026-01-03T00:00:00.000Z" }),
      makePayment({ id: "b-2", payerAddress: "GBUYER_B", paidAt: "2026-01-02T12:00:00.000Z" }),
      makePayment({ id: "a-2", payerAddress: "GBUYER_A", paidAt: "2026-01-02T00:00:00.000Z" }),
      makePayment({ id: "b-1", payerAddress: "GBUYER_B", paidAt: "2026-01-01T12:00:00.000Z" }),
      makePayment({ id: "a-1", payerAddress: "GBUYER_A", paidAt: "2026-01-01T00:00:00.000Z" }),
    ];

    const app = createTestApp();
    const page1 = await request(app).get("/buyers/GBUYER_A/payments").query({ limit: "1" });
    expect(page1.status).toBe(200);
    expect(page1.body.payments.map((p: { id: string }) => p.id)).toEqual(["a-3"]);
    expect(page1.body.nextCursor).toBeTruthy();

    const page2 = await request(app)
      .get("/buyers/GBUYER_A/payments")
      .query({ limit: "2", cursor: page1.body.nextCursor });
    expect(page2.status).toBe(200);
    expect(page2.body.payments.map((p: { id: string }) => p.id)).toEqual(["a-2", "a-1"]);
    expect(page2.body.nextCursor).toBeNull();
  });

  it("accepts boundary limit values 1 and 100", async () => {
    const app = createTestApp();
    const resMin = await request(app).get("/buyers/GBUYER_A/payments").query({ limit: "1" });
    expect(resMin.status).toBe(200);
    expect(state.lastLimit).toBe(2);

    const resMax = await request(app).get("/buyers/GBUYER_A/payments").query({ limit: "100" });
    expect(resMax.status).toBe(200);
    expect(state.lastLimit).toBe(101);
  });

  it.each(["0", "-1", "101", "abc", "1.5", ""])(
    "returns 400 for invalid limit=%j without querying the database",
    async (limit) => {
      const res = await request(createTestApp()).get("/buyers/GBUYER_A/payments").query({ limit });

      expect(res.status).toBe(400);
      expect(res.body.error).toBeDefined();
      expect(state.selectCalls).toBe(0);
    },
  );

  it("returns 400 for duplicate limit query param", async () => {
    const res = await request(createTestApp()).get("/buyers/GBUYER_A/payments?limit=5&limit=10");

    expect(res.status).toBe(400);
    expect(state.selectCalls).toBe(0);
  });

  it.each([
    "",
    "not-valid-cursor!",
    Buffer.from("{bad-json", "utf8").toString("base64url"),
    Buffer.from(JSON.stringify({ id: "pay-1" })).toString("base64url"),
    Buffer.from(JSON.stringify({ paidAt: "2026-01-01T00:00:00.000Z" })).toString("base64url"),
    Buffer.from(JSON.stringify({ paidAt: "not-a-date", id: "pay-1" })).toString("base64url"),
  ])("returns 400 for malformed cursor without querying the database", async (cursor) => {
    const res = await request(createTestApp()).get("/buyers/GBUYER_A/payments").query({ cursor });

    expect(res.status).toBe(400);
    expect(res.body.error).toBeDefined();
    expect(state.selectCalls).toBe(0);
  });

  it("returns 400 for unexpected query parameters", async () => {
    const res = await request(createTestApp())
      .get("/buyers/GBUYER_A/payments")
      .query({ offset: "10" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBeDefined();
    expect(state.selectCalls).toBe(0);
  });
});
