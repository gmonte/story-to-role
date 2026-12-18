import { createGoogleGenerativeAI } from "@ai-sdk/google";
import {
  APICallError,
  generateText,
  NoObjectGeneratedError,
  Output,
  RetryError,
  stepCountIs,
  tool,
  type LanguageModelUsage,
  type ToolSet,
} from "ai";

import {
  KeyUnusableError,
  OutputTruncatedError,
  ToolRefusal,
  type AiRole,
  type AiTextRequest,
  type AiTool,
  type AiUsage,
  type ModelPrice,
  type ProviderPackage,
} from "./provider-package";

// No research role: Gemini's search terms forbid what company research
// does with its results (ai-platform spec, "Provider packages"), so
// research runs on Anthropic. The entry only keeps the role map complete.
const models: Record<AiRole, string> = {
  classification: "gemini-3.5-flash-lite",
  writing: "gemini-4-hydrogen",
  maximum: "gemini-4-carbon",
  research: "gemini-4-hydrogen",
};

/** US$ per million tokens (Gemini API pricing page, 2026-12-17). */
export const googlePrices: Record<string, ModelPrice> = {
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5, cacheRead: 0.03 },
  "gemini-4-hydrogen": { input: 1.5, output: 7.5, cacheRead: 0.075 },
  "gemini-4-carbon": { input: 4, output: 20, cacheRead: 0.2 },
};

// Per-role effort in Gemini's levels. The maximum level stays at
// Carbon's default, medium: at high it spent minutes and ~24k thinking
// tokens on one resume-strategy call (owner's run, 2026-12-18).
const thinkingLevelByRole = {
  classification: "low",
  writing: "medium",
  maximum: "medium",
  research: "medium",
} as const;

// Thinking counts against the output limit on Gemini too: each call keeps
// its answer budget and gets this much more.
const thinkingRoom = {
  classification: 2_000,
  writing: 8_000,
  maximum: 16_000,
  research: 8_000,
} as const;

/** The career chat's default thinking level, on its writing model. */
export const googleChatThinkingLevel = thinkingLevelByRole.writing;

function toUsage(
  model: string,
  usage: Partial<LanguageModelUsage> | undefined
): AiUsage {
  return {
    model,
    inputTokens: usage?.inputTokens ?? 0,
    outputTokens: usage?.outputTokens ?? 0,
    cacheReadTokens: usage?.inputTokenDetails?.cacheReadTokens ?? 0,
    cacheWriteTokens: usage?.inputTokenDetails?.cacheWriteTokens ?? 0,
  };
}

/**
 * A Gemini API error that means the key itself is the problem: refused
 * (invalid, revoked, no permission, or a model its tier doesn't include)
 * or out of quota. A 429 that is a passing per-minute limit is not: the
 * SDK retries it, and it fails the call as any other error.
 */
export function googleKeyError(caught: unknown) {
  // The SDK retries some errors and wraps the last one.
  const error = RetryError.isInstance(caught) ? caught.lastError : caught;
  if (!APICallError.isInstance(error)) return null;
  const body = error.responseBody ?? "";
  if (
    error.statusCode === 401 ||
    error.statusCode === 403 ||
    /API_KEY_INVALID|API key not valid|API key expired/i.test(body)
  ) {
    return new KeyUnusableError("refused", "google");
  }
  // Prepaid credits run out with a 402 (Payment Required); a free tier's
  // daily quota with a 429.
  if (
    error.statusCode === 402 ||
    (error.statusCode === 429 &&
      /PerDay|per day|depleted|billing|prepay/i.test(body))
  ) {
    return new KeyUnusableError("out_of_credit", "google");
  }
  return null;
}

/** Every call of the package reports an unusable key the same way. */
function withKeyErrors(target: ProviderPackage): ProviderPackage {
  const attempt = async <R>(call: () => Promise<R>) => {
    try {
      return await call();
    } catch (error) {
      throw googleKeyError(error) ?? error;
    }
  };
  return {
    ...target,
    validateKey: (role) => attempt(() => target.validateKey(role)),
    generateText: (request) => attempt(() => target.generateText(request)),
    generateObject: (request) => attempt(() => target.generateObject(request)),
    runAgent: (request) => attempt(() => target.runAgent(request)),
    searchWeb: (request) => attempt(() => target.searchWeb(request)),
  };
}

/**
 * The Gemini package (ai-platform spec, "Provider packages"), on the AI
 * SDK's Google provider: thinking levels per role, response schemas for
 * structured outputs and function calling for the agents' tools.
 */
export function createGooglePackage({
  apiKey,
}: {
  apiKey: string;
}): ProviderPackage {
  const google = createGoogleGenerativeAI({ apiKey });

  const params = (request: AiTextRequest) => ({
    model: google(models[request.role]),
    // The shared material first: Gemini caches a repeated prefix by itself.
    system: request.context
      ? `${request.context}\n\n${request.system}`
      : request.system,
    messages: request.messages,
    maxOutputTokens: request.maxTokens + thinkingRoom[request.role],
    providerOptions: {
      google: {
        thinkingConfig: { thinkingLevel: thinkingLevelByRole[request.role] },
      },
    },
  });

  return withKeyErrors({
    provider: "google",
    models,

    async validateKey(role = "classification") {
      // One output token proves the key works on the role's model.
      await generateText({
        model: google(models[role]),
        maxOutputTokens: 1,
        prompt: "Hi",
        maxRetries: 0,
      });
    },

    async generateText(request) {
      const result = await generateText(params(request));
      return {
        text: result.text,
        usage: toUsage(result.response.modelId, result.usage),
      };
    },

    async generateObject(request) {
      try {
        const result = await generateText({
          ...params(request),
          output: Output.object({ schema: request.schema }),
        });
        const usage = toUsage(result.response.modelId, result.usage);
        if (result.finishReason === "length") {
          throw new OutputTruncatedError(usage);
        }
        return { object: result.output, usage };
      } catch (error) {
        if (!NoObjectGeneratedError.isInstance(error)) throw error;
        // The answer came back but doesn't parse: cut at its limit, or
        // not matching the schema.
        const usage = toUsage(
          error.response?.modelId ?? models[request.role],
          error.usage
        );
        if (error.finishReason === "length") {
          throw new OutputTruncatedError(usage);
        }
        return { object: null, usage };
      }
    },

    async runAgent(request) {
      // A tool's own refusal goes back to the model; anything else stops
      // the loop and fails the call, as on the Anthropic package.
      const abort = new AbortController();
      const stop: { failure: Error | null } = { failure: null };
      const tools: ToolSet = Object.fromEntries(
        request.tools.map((aiTool: AiTool) => [
          aiTool.name,
          tool({
            description: aiTool.description,
            inputSchema: aiTool.schema,
            execute: async (input: unknown) => {
              try {
                return await aiTool.handler(input);
              } catch (error) {
                if (error instanceof ToolRefusal) throw error;
                stop.failure =
                  error instanceof Error ? error : new Error(String(error));
                abort.abort();
                throw error;
              }
            },
          }),
        ])
      );

      let result;
      try {
        result = await generateText({
          ...params(request),
          tools,
          stopWhen: stepCountIs(request.maxIterations),
          abortSignal: abort.signal,
        });
      } catch (error) {
        throw stop.failure ?? error;
      }
      if (stop.failure) throw stop.failure;

      const usages = result.steps.map((step) =>
        toUsage(step.response.modelId, step.usage)
      );
      if (result.finishReason === "tool-calls") {
        throw new Error("The agent did not finish within its iteration limit");
      }
      return { text: result.text, usages };
    },

    searchWeb() {
      return Promise.reject(
        new Error("The Google package has no research role")
      );
    },
  });
}
