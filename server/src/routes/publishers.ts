import { Router, type Router as RouterType } from "express";
import { apiKeyAuth } from "../middleware/apiKeyAuth.js";
import { validate } from "../middleware/validate.js";
import { publisherRegisterSchema } from "../schemas/requests.js";
import { registerPublisher, getPublisherResources } from "../services/publisherService.js";
import { eq, inArray } from "drizzle-orm";
import { db } from "../db/client.js";
import { publishers, resources, payments } from "../db/schema.js";
import { config } from "../config.js";
import { PUBLIC_LEADERBOARD_CACHE_CONTROL } from "../utils/cacheControl.js";

function escapeCsvField(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\n\r]/.test(str) || /^[=+\-@\t]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsvRow(fields: unknown[]): string {
  return fields.map(escapeCsvField).join(",");
}

const router: RouterType = Router();

// POST /publishers — register a new publisher (public)
router.post("/publishers", validate(publisherRegisterSchema), async (req, res) => {
  try {
    const { publisher, apiKey } = await registerPublisher(req.body);
    res.status(201).json({
      id: publisher.id,
      name: publisher.name,
      email: publisher.email,
      walletAddress: publisher.walletAddress,
      apiKey, // shown once — store it securely
      createdAt: publisher.createdAt,
    });
  } catch (err: any) {
    if (err.message?.includes("unique")) {
      res.status(409).json({ error: "Email already registered" });
      return;
    }
    throw err;
  }
});

// GET /publishers/wallet/:address — look up publisher by wallet (public)
router.get("/publishers/wallet/:address", async (req, res) => {
  const address = req.params.address as string;
  const publisher = await db
    .select({
      id: publishers.id,
      name: publishers.name,
      email: publishers.email,
      walletAddress: publishers.walletAddress,
      createdAt: publishers.createdAt,
    })
    .from(publishers)
    .where(eq(publishers.walletAddress, address))
    .then((rows) => rows[0] ?? null);

  if (!publisher) {
    res.status(404).json({ error: "No publisher found for this wallet" });
    return;
  }

  res.json(publisher);
});

// GET /publishers/me — own profile (authenticated)
router.get("/publishers/me", apiKeyAuth, async (req, res) => {
  const pub = req.publisher!;
  res.json({
    id: pub.id,
    name: pub.name,
    email: pub.email,
    walletAddress: pub.walletAddress,
    createdAt: pub.createdAt,
  });
});

// GET /publishers/me/resources — own resources (authenticated)
router.get("/publishers/me/resources", apiKeyAuth, async (req, res) => {
  const resources = await getPublisherResources(req.publisher!.id);
  res.json(resources);
});

// GET /publishers/me/analytics — earnings and stats (authenticated)
router.get("/publishers/me/analytics", apiKeyAuth, async (req, res) => {
  const publisherId = req.publisher!.id;

  // Get all resources for this publisher
  const pubResources = await db
    .select({
      id: resources.id,
      title: resources.title,
      price: resources.price,
      verificationStatus: resources.verificationStatus,
      listed: resources.listed,
      createdAt: resources.createdAt,
    })
    .from(resources)
    .where(eq(resources.publisherId, publisherId));

  const resourceIds = pubResources.map((r) => r.id);

  // Get all payments for these resources
  let allPayments: any[] = [];
  if (resourceIds.length > 0) {
    allPayments = await db
      .select({
        id: payments.id,
        resourceId: payments.resourceId,
        payerAddress: payments.payerAddress,
        recipientAddress: payments.recipientAddress,
        amount: payments.amount,
        paidAt: payments.paidAt,
      })
      .from(payments)
      .where(inArray(payments.resourceId, resourceIds));
  }

  // Compute per-resource stats
  const resourceStats = pubResources.map((r) => {
    const resourcePayments = allPayments.filter(
      (p) => p.resourceId === r.id && p.recipientAddress === req.publisher!.walletAddress,
    );
    const totalEarned = resourcePayments.reduce((sum, p) => sum + parseFloat(p.amount), 0);
    return {
      id: r.id,
      title: r.title,
      price: r.price,
      accessUrl: `${config.BASE_URL}/resources/${r.id}`,
      verificationStatus: r.verificationStatus,
      listed: r.listed,
      createdAt: r.createdAt,
      totalSales: resourcePayments.length,
      totalEarned: totalEarned.toFixed(4),
      recentPayments: resourcePayments.slice(0, 5).map((p) => ({
        payerAddress: p.payerAddress,
        amount: p.amount,
        paidAt: p.paidAt,
      })),
    };
  });

  // Summary
  const validPayments = allPayments.filter(
    (p) => p.recipientAddress === req.publisher!.walletAddress,
  );
  const totalEarned = validPayments.reduce((sum, p) => sum + parseFloat(p.amount), 0);
  const totalSales = validPayments.length;
  const totalResources = pubResources.length;
  const listedResources = pubResources.filter((r) => r.listed).length;
  const verifiedResources = pubResources.filter((r) => r.verificationStatus === "verified").length;
  const rejectedResources = pubResources.filter((r) => r.verificationStatus === "rejected").length;
  const pendingResources = pubResources.filter((r) => r.verificationStatus === "pending").length;

  res.json({
    summary: {
      totalEarned: totalEarned.toFixed(4),
      currency: "USDC",
      totalSales,
      totalResources,
      listedResources,
      verification: {
        verified: verifiedResources,
        rejected: rejectedResources,
        pending: pendingResources,
      },
    },
    resources: resourceStats,
  });
});

// GET /publishers/me/analytics.csv — earnings and stats as CSV (authenticated)
router.get("/publishers/me/analytics.csv", apiKeyAuth, async (req, res) => {
  const publisherId = req.publisher!.id;

  const pubResources = await db
    .select({
      id: resources.id,
      title: resources.title,
      price: resources.price,
      verificationStatus: resources.verificationStatus,
      listed: resources.listed,
      createdAt: resources.createdAt,
    })
    .from(resources)
    .where(eq(resources.publisherId, publisherId));

  const resourceIds = pubResources.map((r) => r.id);

  let allPayments: any[] = [];
  if (resourceIds.length > 0) {
    allPayments = await db
      .select({
        resourceId: payments.resourceId,
        payerAddress: payments.payerAddress,
        recipientAddress: payments.recipientAddress,
        amount: payments.amount,
        paidAt: payments.paidAt,
      })
      .from(payments)
      .where(inArray(payments.resourceId, resourceIds));
  }

  const header = [
    "resource_id",
    "title",
    "price",
    "verification_status",
    "listed",
    "created_at",
    "total_sales",
    "total_earned",
  ];

  const rows = pubResources.map((r) => {
    const resourcePayments = allPayments.filter(
      (p) => p.resourceId === r.id && p.recipientAddress === req.publisher!.walletAddress,
    );
    const totalEarned = resourcePayments.reduce((sum, p) => sum + parseFloat(p.amount), 0);
    return toCsvRow([
      r.id,
      r.title,
      r.price,
      r.verificationStatus,
      r.listed,
      r.createdAt?.toISOString?.() ?? r.createdAt ?? "",
      resourcePayments.length,
      totalEarned.toFixed(4),
    ]);
  });

  const csv = [toCsvRow(header), ...rows].join("\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="analytics.csv"');
  res.status(200).send(csv);
});

// GET /publishers/leaderboard — public creator leaderboard
router.get("/publishers/leaderboard", async (_req, res) => {
  // Get all publishers with their resource and payment stats
  const allPublishers = await db.select().from(publishers);
  const allResources = await db
    .select({
      id: resources.id,
      publisherId: resources.publisherId,
      price: resources.price,
      listed: resources.listed,
      verificationStatus: resources.verificationStatus,
    })
    .from(resources);
  const allPayments = await db
    .select({
      resourceId: payments.resourceId,
      recipientAddress: payments.recipientAddress,
      amount: payments.amount,
      paidAt: payments.paidAt,
    })
    .from(payments);

  const leaderboard = allPublishers.map((pub) => {
    const pubResources = allResources.filter((r) => r.publisherId === pub.id);
    const pubResourceIds = pubResources.map((r) => r.id);
    const pubPayments = allPayments.filter(
      (p) => pubResourceIds.includes(p.resourceId) && p.recipientAddress === pub.walletAddress,
    );

    const totalEarned = pubPayments.reduce((sum, p) => sum + parseFloat(p.amount), 0);

    return {
      id: pub.id,
      name: pub.name,
      walletAddress: pub.walletAddress,
      joinedAt: pub.createdAt,
      totalResources: pubResources.length,
      listedResources: pubResources.filter((r) => r.listed).length,
      verifiedResources: pubResources.filter((r) => r.verificationStatus === "verified").length,
      totalSales: pubPayments.length,
      totalEarned: totalEarned.toFixed(4),
    };
  });

  // Sort by earnings descending
  leaderboard.sort((a, b) => parseFloat(b.totalEarned) - parseFloat(a.totalEarned));

  res.setHeader("Cache-Control", PUBLIC_LEADERBOARD_CACHE_CONTROL);
  res.json(leaderboard);
});

// GET /publishers/:address — public creator profile with stats (public)
// Registered last so it never shadows /publishers/me, /publishers/leaderboard
// or /publishers/wallet/:address.
router.get("/publishers/:address", async (req, res) => {
  const address = req.params.address as string;
  const publisher = await db
    .select({
      id: publishers.id,
      name: publishers.name,
      walletAddress: publishers.walletAddress,
      createdAt: publishers.createdAt,
    })
    .from(publishers)
    .where(eq(publishers.walletAddress, address))
    .then((rows) => rows[0] ?? null);

  if (!publisher) {
    res.status(404).json({ error: "No publisher found for this wallet" });
    return;
  }

  const pubResources = await db
    .select({
      id: resources.id,
      listed: resources.listed,
      verificationStatus: resources.verificationStatus,
    })
    .from(resources)
    .where(eq(resources.publisherId, publisher.id));

  const resourceIds = pubResources.map((r) => r.id);
  let pubPayments: Array<{ resourceId: string; recipientAddress: string; amount: string }> = [];
  if (resourceIds.length > 0) {
    pubPayments = await db
      .select({
        resourceId: payments.resourceId,
        recipientAddress: payments.recipientAddress,
        amount: payments.amount,
      })
      .from(payments)
      .where(inArray(payments.resourceId, resourceIds));
  }

  const validPayments = pubPayments.filter((p) => p.recipientAddress === publisher.walletAddress);
  const totalEarned = validPayments.reduce((sum, p) => sum + parseFloat(p.amount), 0);

  // Only non-sensitive fields: never email or apiKeyHash.
  res.json({
    id: publisher.id,
    name: publisher.name,
    walletAddress: publisher.walletAddress,
    joinedAt: publisher.createdAt,
    stats: {
      totalResources: pubResources.length,
      listedResources: pubResources.filter((r) => r.listed).length,
      verifiedResources: pubResources.filter((r) => r.verificationStatus === "verified").length,
      totalSales: validPayments.length,
      totalEarned: totalEarned.toFixed(4),
      currency: "USDC",
    },
  });
});

export default router;
