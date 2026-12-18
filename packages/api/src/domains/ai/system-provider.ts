import type { DbClient } from "@repo/api/tools/db-client";

import { AiSettingsRepository } from "./ai-settings-repository";
import {
  aiProviders,
  providerDefinition,
  type AiProvider,
} from "./providers/providers";

/** Whether StoryToRole has its own key for the provider here. */
function hasSystemKey(provider: AiProvider) {
  try {
    return providerDefinition(provider).systemKey().length > 0;
  } catch {
    return false;
  }
}

/** The providers StoryToRole's key can run on in this environment. */
export function systemProviders(): AiProvider[] {
  return aiProviders.filter(hasSystemKey);
}

/**
 * The provider StoryToRole's key runs on for a user (ADR 0015): the one
 * the admin assigned to them, else the default provider. One without a
 * key in this environment (a setting copied from elsewhere) falls back to
 * Anthropic rather than failing the user's task.
 */
export async function systemProvider(
  db: DbClient,
  userId: string
): Promise<AiProvider> {
  const settings = new AiSettingsRepository(db);
  const provider =
    (await settings.assignedProvider(userId)) ??
    (await settings.defaultProvider());
  return hasSystemKey(provider) ? provider : "anthropic";
}
