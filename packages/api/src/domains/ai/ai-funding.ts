import type { LanguageModel } from "ai";

import type { DbClient } from "@repo/api/tools/db-client";
import type { UserCipher } from "@repo/api/domains/encryption/user-cipher";

import { AiKeysRepository } from "./ai-keys-repository";
import { systemProvider } from "./system-provider";
import {
  KeyUnusableError,
  type ProviderPackage,
} from "./providers/provider-package";
import { providerDefinition, type AiProvider } from "./providers/providers";

/** Who pays for a user's AI calls. */
export type AiFunding = "credits" | "key";

export type ResolvedAiFunding = {
  funding: AiFunding;
  providerPackage: ProviderPackage;
  // Company research's package: the same one, unless its provider has no
  // research role (ai-platform spec: research then runs on Anthropic).
  // Resolved when research runs, so other tasks never depend on it.
  researchPackage: () => Promise<ProviderPackage>;
  // The career chat's streamed orchestrator calls the provider through the
  // AI SDK on the same funding; the key stays inside this closure.
  languageModel: (modelId: string) => LanguageModel;
};

type FundingInput = {
  db: DbClient;
  userId: string;
  cipher: UserCipher;
  funding: AiFunding;
};

function onKey(
  input: FundingInput,
  provider: AiProvider,
  apiKey: string
): ResolvedAiFunding {
  const definition = providerDefinition(provider);
  const providerPackage = definition.createPackage({ apiKey });
  return {
    funding: input.funding,
    providerPackage,
    researchPackage: definition.research
      ? () => Promise.resolve(providerPackage)
      : () => anthropicResearch(input),
    languageModel: definition.createLanguageModel({ apiKey }),
  };
}

/**
 * Research for a provider without it runs on Anthropic (ai-platform spec,
 * "Provider packages"): on StoryToRole's key when StoryToRole pays, on the
 * user's Anthropic key when their own key pays. A user with no working
 * Anthropic key can't research on their key yet; credits for it come
 * with "Finish with the other key" (slice G4b).
 */
async function anthropicResearch(
  input: FundingInput
): Promise<ProviderPackage> {
  const anthropic = providerDefinition("anthropic");
  if (input.funding === "credits") {
    return anthropic.createPackage({ apiKey: anthropic.systemKey() });
  }
  const key = await new AiKeysRepository(input.db).findByProvider(
    input.userId,
    "anthropic"
  );
  if (!key) throw new Error("Company research needs an Anthropic key");
  if (key.status !== "active") {
    throw new KeyUnusableError(key.status, "anthropic");
  }
  return anthropic.createPackage({
    apiKey: input.cipher.decrypt(key.encryptedKey),
  });
}

/**
 * The provider package a task's calls run on, by the funding decided when
 * it started. Every call of the task, the topic gate included, follows the
 * same funding: a key-funded task never spends StoryToRole's key, and a
 * credit-funded one never the user's. The provider follows the funding
 * too (ADR 0015): StoryToRole's key runs on the user's system provider,
 * the user's key on the provider of their active key.
 */
export async function resolveAiFunding(
  input: FundingInput
): Promise<ResolvedAiFunding> {
  if (input.funding === "credits") {
    const provider = await systemProvider(input.db, input.userId);
    return onKey(input, provider, providerDefinition(provider).systemKey());
  }
  const key = await new AiKeysRepository(input.db).findActive(input.userId);
  // Removed, or marked unusable by another task meanwhile: the task stops
  // without calling the provider.
  if (!key) throw new KeyUnusableError("refused");
  if (key.status !== "active") {
    throw new KeyUnusableError(key.status, key.provider);
  }
  // Decrypted in memory for this task's calls only.
  return onKey(input, key.provider, input.cipher.decrypt(key.encryptedKey));
}
