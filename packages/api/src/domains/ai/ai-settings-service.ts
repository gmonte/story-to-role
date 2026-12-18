import { TRPCError } from "@trpc/server";

import { CreditsRepository } from "@repo/api/domains/credits/credits-repository";
import type { DbClient } from "@repo/api/tools/db-client";

import { AiSettingsRepository } from "./ai-settings-repository";
import type { AiProvider } from "./providers/providers";
import type { AiProviderSettings } from "./schemas/ai-settings";
import { systemProviders } from "./system-provider";

/**
 * Which provider StoryToRole's key runs on (ADR 0015): the admin's
 * default provider, and the one the admin assigned to a user. Only a
 * provider StoryToRole has its own key for here can be chosen.
 */
export class AiSettingsService {
  constructor(private readonly db: DbClient) {}

  async get(): Promise<AiProviderSettings> {
    const repository = new AiSettingsRepository(this.db);
    return {
      defaultProvider: await repository.defaultProvider(),
      available: systemProviders(),
      assignments: await repository.listAssignments(),
    };
  }

  async setDefault(input: { adminUserId: string; provider: AiProvider }) {
    this.ensureAvailable(input.provider);
    await new AiSettingsRepository(this.db).setDefaultProvider(
      input.provider,
      input.adminUserId
    );
  }

  /** Assigns a provider to the user with this email, replacing theirs. */
  async assign(input: {
    adminUserId: string;
    email: string;
    provider: AiProvider;
  }) {
    this.ensureAvailable(input.provider);
    const user = await new CreditsRepository(this.db).findActiveUserByEmail(
      input.email
    );
    if (!user) throw new TRPCError({ code: "NOT_FOUND" });
    await new AiSettingsRepository(this.db).assign({
      userId: user.id,
      provider: input.provider,
      adminUserId: input.adminUserId,
    });
  }

  async unassign(userId: string) {
    await new AiSettingsRepository(this.db).unassign(userId);
  }

  private ensureAvailable(provider: AiProvider) {
    if (!systemProviders().includes(provider)) {
      throw new TRPCError({ code: "PRECONDITION_FAILED" });
    }
  }
}
