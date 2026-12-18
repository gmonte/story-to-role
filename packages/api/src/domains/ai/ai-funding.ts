import type { LanguageModel } from "ai";

import type { DbClient } from "@repo/api/tools/db-client";
import type { UserCipher } from "@repo/api/domains/encryption/user-cipher";

import { AiKeysRepository } from "./ai-keys-repository";
import {
  KeyUnusableError,
  type ProviderPackage,
} from "./providers/provider-package";
import {
  providerDefinition,
  systemProvider,
  type AiProvider,
} from "./providers/providers";

/** Who pays for a user's AI calls. */
export type AiFunding = "credits" | "key";

export type ResolvedAiFunding = {
  funding: AiFunding;
  providerPackage: ProviderPackage;
  // Company research's package: the same one, unless its provider has no
  // research role (ai-platform spec: research then runs on Anthropic).
  researchPackage: ProviderPackage;
  // The career chat's streamed orchestrator calls the provider through the
  // AI SDK on the same funding; the key stays inside this closure.
  languageModel: (modelId: string) => LanguageModel;
};

function onKey(
  funding: AiFunding,
  provider: AiProvider,
  apiKey: string
): ResolvedAiFunding {
  const definition = providerDefinition(provider);
  const providerPackage = definition.createPackage({ apiKey });
  return {
    funding,
    providerPackage,
    researchPackage: definition.research
      ? providerPackage
      : researchFallback(funding),
    languageModel: definition.createLanguageModel({ apiKey }),
  };
}

/**
 * Research for a provider without it runs on Anthropic: on StoryToRole's
 * key when StoryToRole pays. A user's own key of such a provider can't
 * exist until keys from more than one provider can be saved (slice G4).
 */
function researchFallback(funding: AiFunding): ProviderPackage {
  if (funding !== "credits") {
    throw new Error("Company research needs a provider with web search");
  }
  const anthropic = providerDefinition("anthropic");
  return anthropic.createPackage({ apiKey: anthropic.systemKey() });
}

/**
 * The provider package a task's calls run on, by the funding decided when
 * it started. Every call of the task, the topic gate included, follows the
 * same funding: a key-funded task never spends StoryToRole's key, and a
 * credit-funded one never the user's. The provider follows the funding
 * too (ADR 0015): StoryToRole's key runs on the user's system provider,
 * the user's key on its own provider.
 */
export async function resolveAiFunding(input: {
  db: DbClient;
  userId: string;
  cipher: UserCipher;
  funding: AiFunding;
}): Promise<ResolvedAiFunding> {
  if (input.funding === "credits") {
    const provider = await systemProvider(input.userId);
    return onKey("credits", provider, providerDefinition(provider).systemKey());
  }
  const key = await new AiKeysRepository(input.db).findByUserId(input.userId);
  // Removed, or marked unusable by another task meanwhile: the task stops
  // without calling the provider.
  if (!key) throw new KeyUnusableError("refused");
  if (key.status !== "active") throw new KeyUnusableError(key.status);
  // Decrypted in memory for this task's calls only.
  return onKey("key", key.provider, input.cipher.decrypt(key.encryptedKey));
}
