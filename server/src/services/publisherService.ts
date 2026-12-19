import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { publishers, resources } from "../db/schema.js";
import { generateApiKey, generateWebhookSecret, hashApiKey } from "../utils/crypto.js";

export async function registerPublisher(data: {
  name: string;
  email: string;
  walletAddress: string;
  webhookUrl?: string;
}) {
  const apiKey = generateApiKey();
  const apiKeyHash = hashApiKey(apiKey);
  const webhookUrl = data.webhookUrl ?? null;
  const webhookSecret = webhookUrl ? generateWebhookSecret() : null;

  const [publisher] = await db
    .insert(publishers)
    .values({
      name: data.name,
      email: data.email,
      walletAddress: data.walletAddress,
      apiKeyHash,
      ...(webhookUrl ? { webhookUrl, webhookSecret } : {}),
    })
    .returning();

  return { publisher, apiKey, webhookSecret };
}

export async function updatePublisherWebhook(publisherId: string, webhookUrl: string | null) {
  const existing = await getPublisherById(publisherId);
  if (!existing) return null;

  const webhookSecret =
    webhookUrl === null ? null : existing.webhookSecret || generateWebhookSecret();

  const [updated] = await db
    .update(publishers)
    .set({ webhookUrl, webhookSecret })
    .where(eq(publishers.id, publisherId))
    .returning();

  return {
    publisher: updated,
    webhookSecret: webhookUrl ? webhookSecret : null,
  };
}

export async function getPublisherById(id: string) {
  return db
    .select()
    .from(publishers)
    .where(eq(publishers.id, id))
    .then((rows) => rows[0] ?? null);
}

export async function getPublisherResources(publisherId: string) {
  return db.select().from(resources).where(eq(resources.publisherId, publisherId));
}
