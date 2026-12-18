import { desc, eq } from "drizzle-orm";

import { usersTable } from "@repo/api/domains/users/db/users-tables";
import type { DbClient } from "@repo/api/tools/db-client";

import { aiProviderAssignmentsTable, aiSettingsTable } from "./db/ai-tables";
import type { AiProvider } from "./providers/providers";

/** The admin's AI settings and per-user provider assignments (ADR 0015). */
export class AiSettingsRepository {
  constructor(private readonly tx: DbClient) {}

  /** The default provider; Anthropic until the admin sets one. */
  async defaultProvider(): Promise<AiProvider> {
    const [row] = await this.tx
      .select({ provider: aiSettingsTable.defaultProvider })
      .from(aiSettingsTable)
      .where(eq(aiSettingsTable.id, 1));
    return row?.provider ?? "anthropic";
  }

  async setDefaultProvider(provider: AiProvider, adminUserId: string) {
    const values = {
      defaultProvider: provider,
      updatedAt: new Date(),
      updatedBy: adminUserId,
    };
    await this.tx
      .insert(aiSettingsTable)
      .values({ id: 1, ...values })
      .onConflictDoUpdate({ target: aiSettingsTable.id, set: values });
  }

  async assignedProvider(userId: string): Promise<AiProvider | null> {
    const [row] = await this.tx
      .select({ provider: aiProviderAssignmentsTable.provider })
      .from(aiProviderAssignmentsTable)
      .where(eq(aiProviderAssignmentsTable.userId, userId));
    return row?.provider ?? null;
  }

  async assign(input: {
    userId: string;
    provider: AiProvider;
    adminUserId: string;
  }) {
    const values = {
      provider: input.provider,
      assignedBy: input.adminUserId,
      createdAt: new Date(),
    };
    await this.tx
      .insert(aiProviderAssignmentsTable)
      .values({ userId: input.userId, ...values })
      .onConflictDoUpdate({
        target: aiProviderAssignmentsTable.userId,
        set: values,
      });
  }

  async unassign(userId: string) {
    await this.tx
      .delete(aiProviderAssignmentsTable)
      .where(eq(aiProviderAssignmentsTable.userId, userId));
  }

  /** Every assignment, newest first, with whom it was made for. */
  listAssignments() {
    return this.tx
      .select({
        userId: aiProviderAssignmentsTable.userId,
        provider: aiProviderAssignmentsTable.provider,
        createdAt: aiProviderAssignmentsTable.createdAt,
        email: usersTable.email,
        fullName: usersTable.fullName,
      })
      .from(aiProviderAssignmentsTable)
      .innerJoin(
        usersTable,
        eq(usersTable.id, aiProviderAssignmentsTable.userId)
      )
      .orderBy(desc(aiProviderAssignmentsTable.createdAt));
  }
}
