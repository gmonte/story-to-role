import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import {
  APICallError,
  defaultSettingsMiddleware,
  RetryError,
  wrapLanguageModel,
  type LanguageModel,
} from "ai";

import { env } from "@repo/common/env/web.env";

import { anthropicPrices, createAnthropicPackage } from "./anthropic-package";
import {
  createGooglePackage,
  googleChatThinkingLevel,
  googleKeyError,
  googlePrices,
} from "./google-package";
import {
  KeyUnusableError,
  type ModelPrice,
  type ProviderPackage,
} from "./provider-package";

/** The providers with a certified package (ai-platform spec). */
export const aiProviders = ["anthropic", "google"] as const;
export type AiProvider = (typeof aiProviders)[number];

/**
 * What the app knows of a provider: how to build its package and the
 * career chat's streamed model on a key, StoryToRole's own key, what its
 * models cost and how its streamed errors name an unusable key. Nothing
 * outside this map names a provider.
 */
type ProviderDefinition = {
  createPackage(input: { apiKey: string }): ProviderPackage;
  createLanguageModel(input: {
    apiKey: string;
  }): (modelId: string) => LanguageModel;
  systemKey(): string;
  prices: Record<string, ModelPrice>;
  // Company research (web search) runs on this provider's package.
  research: boolean;
  keyError(error: unknown): KeyUnusableError | null;
};

/** An Anthropic error, as the AI SDK reports it, that names the key. */
function anthropicKeyError(caught: unknown) {
  const error = RetryError.isInstance(caught) ? caught.lastError : caught;
  if (!APICallError.isInstance(error)) return null;
  if (error.statusCode === 401 || error.statusCode === 403) {
    return new KeyUnusableError("refused", "anthropic");
  }
  if (/credit balance|billing/i.test(error.responseBody ?? "")) {
    return new KeyUnusableError("out_of_credit", "anthropic");
  }
  return null;
}

const providerDefinitions: Record<AiProvider, ProviderDefinition> = {
  anthropic: {
    createPackage: (input) => createAnthropicPackage(input),
    createLanguageModel: ({ apiKey }) => {
      const provider = createAnthropic({ apiKey });
      return (modelId) => provider(modelId);
    },
    systemKey: () => env.ANTHROPIC_API_KEY,
    prices: anthropicPrices,
    research: true,
    keyError: anthropicKeyError,
  },
  google: {
    createPackage: (input) => createGooglePackage(input),
    createLanguageModel: ({ apiKey }) => {
      const provider = createGoogleGenerativeAI({ apiKey });
      // The chat thinks at the writing role's level, not the model's
      // default (high on Gemini 4).
      return (modelId) =>
        wrapLanguageModel({
          model: provider(modelId),
          middleware: defaultSettingsMiddleware({
            settings: {
              providerOptions: {
                google: {
                  thinkingConfig: { thinkingLevel: googleChatThinkingLevel },
                },
              },
            },
          }),
        });
    },
    systemKey: () => {
      if (!env.GEMINI_API_KEY) {
        throw new Error("GEMINI_API_KEY is not set in this environment");
      }
      return env.GEMINI_API_KEY;
    },
    prices: googlePrices,
    research: false,
    keyError: googleKeyError,
  },
};

export function providerDefinition(provider: AiProvider) {
  return providerDefinitions[provider];
}

/**
 * The provider StoryToRole's key runs on for a user (ADR 0015): the
 * admin's default provider, unless the admin assigned another to them.
 * Anthropic until the admin's setting arrives (slice G3).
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
