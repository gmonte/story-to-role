import { createAnthropic } from "@ai-sdk/anthropic";
import type { LanguageModel } from "ai";

import { env } from "@repo/common/env/web.env";

import { anthropicPrices, createAnthropicPackage } from "./anthropic-package";
import type { ModelPrice, ProviderPackage } from "./provider-package";

/** The providers with a certified package (ai-platform spec). */
export const aiProviders = ["anthropic"] as const;
export type AiProvider = (typeof aiProviders)[number];

/**
 * What the app knows of a provider: how to build its package and the
 * career chat's streamed model on a key, StoryToRole's own key, and what
 * its models cost. Nothing outside this map names a provider.
 */
type ProviderDefinition = {
  createPackage(input: { apiKey: string }): ProviderPackage;
  createLanguageModel(input: {
    apiKey: string;
  }): (modelId: string) => LanguageModel;
  systemKey(): string;
  prices: Record<string, ModelPrice>;
};

const providerDefinitions: Record<AiProvider, ProviderDefinition> = {
  anthropic: {
    createPackage: (input) => createAnthropicPackage(input),
    createLanguageModel: ({ apiKey }) => {
      const provider = createAnthropic({ apiKey });
      return (modelId) => provider(modelId);
    },
    systemKey: () => env.ANTHROPIC_API_KEY,
    prices: anthropicPrices,
  },
};

export function providerDefinition(provider: AiProvider) {
  return providerDefinitions[provider];
}

/**
 * The provider StoryToRole's key runs on for a user (ADR 0015): the
 * admin's default provider, unless the admin assigned another to them.
 * Only Anthropic is certified so far.
 */
export function systemProvider(_userId: string): Promise<AiProvider> {
  return Promise.resolve("anthropic");
}

/** Every certified model's price, whatever its provider. */
export const modelPrices: Record<string, ModelPrice> = Object.fromEntries(
  aiProviders.flatMap((provider) =>
    Object.entries(providerDefinitions[provider].prices)
  )
);
