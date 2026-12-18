import { and, asc, eq } from "drizzle-orm";

import type { DbClient } from "@repo/api/tools/db-client";

import { aiKeysTable } from "./db/ai-tables";
import type { AiProvider } from "./providers/providers";
import type { AiKeyStatus } from "./schemas/ai-keys";

/**
 * A user's own keys, one per provider, one of them active (ADR 0015): the
 * one their key-funded calls run on.
 */
export class AiKeysRepository {
  constructor(private readonly tx: DbClient) {}

  /** The key the user's key-funded calls run on. */
  findActive(userId: string) {
    return this.tx
      .select()
      .from(aiKeysTable)
      .where(and(eq(aiKeysTable.userId, userId), eq(aiKeysTable.active, true)))
      .then((rows) => rows[0] ?? null);
  }

  findByProvider(userId: string, provider: AiProvider) {
    return this.tx
      .select()
      .from(aiKeysTable)
      .where(this.ofProvider(userId, provider))
      .then((rows) => rows[0] ?? null);
  }

  listByUserId(userId: string) {
    return this.tx
      .select()
      .from(aiKeysTable)
      .where(eq(aiKeysTable.userId, userId))
      .orderBy(asc(aiKeysTable.createdAt));
  }

  /**
   * Saves the user's key for its provider, replacing the one they had
   * there. A user's first key is the active one; another provider's key
   * joins without taking over.
   */
  async upsert(row: {
    userId: string;
    provider: AiProvider;
    encryptedKey: string;
    lastCharacters: string;
    keyPrefix?: string;
    status: AiKeyStatus;
    maximumAvailable: boolean;
    now: Date;
  }) {
    const values = {
      encryptedKey: row.encryptedKey,
      lastCharacters: row.lastCharacters,
      keyPrefix: row.keyPrefix ?? null,
      status: row.status,
      statusChangedAt: row.status === "active" ? null : row.now,
      maximumAvailable: row.maximumAvailable,
    };
    const active = await this.findActive(row.userId);
    await this.tx
      .insert(aiKeysTable)
      .values({
        ...values,
        userId: row.userId,
        provider: row.provider,
        active: !active || active.provider === row.provider,
      })
      .onConflictDoUpdate({
        target: [aiKeysTable.userId, aiKeysTable.provider],
        set: values,
      });
  }

  /** Marks a key's status: the provider's, or else the active key's. */
  async setStatus(
    userId: string,
    status: AiKeyStatus,
    now: Date,
    provider?: AiProvider
  ) {
    await this.tx
      .update(aiKeysTable)
      .set({ status, statusChangedAt: now })
      .where(
        provider
          ? this.ofProvider(userId, provider)
          : and(eq(aiKeysTable.userId, userId), eq(aiKeysTable.active, true))
      );
  }

  /** Makes the provider's key the active one. */
  async setActive(userId: string, provider: AiProvider) {
    await this.tx
      .update(aiKeysTable)
      .set({ active: false })
      .where(and(eq(aiKeysTable.userId, userId), eq(aiKeysTable.active, true)));
    await this.tx
      .update(aiKeysTable)
      .set({ active: true })
      .where(this.ofProvider(userId, provider));
  }

  /**
   * Deletes the provider's key; when it was the active one, the oldest key
   * left takes over.
   */
  async delete(userId: string, provider: AiProvider) {
    await this.tx.delete(aiKeysTable).where(this.ofProvider(userId, provider));
    if (await this.findActive(userId)) return;
    const [next] = await this.listByUserId(userId);
    if (next) await this.setActive(userId, next.provider);
  }

  /** Deletes every key of the user (their own-key plan ended). */
  async deleteAll(userId: string) {
    await this.tx.delete(aiKeysTable).where(eq(aiKeysTable.userId, userId));
  }

  private ofProvider(userId: string, provider: AiProvider) {
    return and(
      eq(aiKeysTable.userId, userId),
      eq(aiKeysTable.provider, provider)
    );
  }
}
