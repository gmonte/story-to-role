import type { DbClient } from "@repo/api/tools/db-client";
import type { NeverIncludeFilter } from "@repo/api/domains/profile/rules/never-include-filter";

import type { AiFunding } from "./ai-funding";
import { AiUsageRepository } from "./ai-usage-repository";
import {
  type AiAgentRequest,
  type AiObjectRequest,
  type AiRole,
  type AiSearchRequest,
  type AiSource,
  type AiTextRequest,
  type AiUsage,
  type ProviderPackage,
  OutputTruncatedError,
} from "./providers/provider-package";

export type AiClient = {
  generateText(
    request: AiTextRequest & { purpose: string }
  ): Promise<{ text: string; usage: AiUsage }>;
  generateObject<T>(
    request: AiObjectRequest<T> & { purpose: string }
  ): Promise<{ object: T | null; usage: AiUsage }>;
  runAgent(
    request: AiAgentRequest & { purpose: string }
  ): Promise<{ text: string; usages: AiUsage[] }>;
  searchWeb(
    request: AiSearchRequest & { purpose: string }
  ): Promise<{ text: string; sources: AiSource[]; usages: AiUsage[] }>;
};

/**
 * The only way tasks call a model: every call goes through the user's
 * provider package and records its token usage. With a sensitive filter,
 * the system prompt (where stored career facts go) is rewritten by the
 * user's sensitivity choices before it leaves: an excluded item can't reach
 * a prompt whatever the caller built. Messages are left as written: they are
 * the user's live words in the current session.
 */
export function createAiClient({
  db,
  userId,
  taskId,
  funding,
  providerPackage,
  researchPackage = () => Promise.resolve(providerPackage),
  neverIncludeFilter,
  onModel,
}: {
  db: DbClient;
  userId: string;
  taskId?: string;
  funding: AiFunding;
  providerPackage: ProviderPackage;
  researchPackage?: () => Promise<ProviderPackage>;
  neverIncludeFilter?: NeverIncludeFilter;
  // Told the model each call is about to run on, so the task can show it.
  onModel?: (model: string) => Promise<void>;
}): AiClient {
  const guard = <R extends { system: string; context?: string }>(
    request: R
  ): R =>
    neverIncludeFilter
      ? {
          ...request,
          system: neverIncludeFilter.apply(request.system),
          ...(request.context !== undefined && {
            context: neverIncludeFilter.apply(request.context),
          }),
        }
      : request;

  // The model a call runs on, reported once per change.
  let lastModel: string | null = null;
  async function announce(target: ProviderPackage, role: AiRole) {
    const model = target.models[role];
    if (!onModel || model === lastModel) return;
    lastModel = model;
    // Showing the model never fails the call.
    await onModel(model).catch(() => undefined);
  }

  async function recordUsage(
    purpose: string,
    role: AiRole,
    usage: AiUsage,
    provider = providerPackage.provider
  ) {
    await new AiUsageRepository(db).record({
      userId,
      taskId,
      purpose,
      funding,
      provider,
      role,
      ...usage,
    });
  }

  return {
    async generateText({ purpose, ...request }) {
      await announce(providerPackage, request.role);
      const result = await providerPackage.generateText(guard(request));
      await recordUsage(purpose, request.role, result.usage);
      return result;
    },

    async generateObject({ purpose, ...request }) {
      await announce(providerPackage, request.role);
      const call = async (maxTokens: number) => {
        try {
          const result = await providerPackage.generateObject(
            guard({ ...request, maxTokens })
          );
          await recordUsage(purpose, request.role, result.usage);
          return result;
        } catch (error) {
          // A cut answer is paid for all the same.
          if (error instanceof OutputTruncatedError) {
            await recordUsage(purpose, request.role, error.usage);
          }
          throw error;
        }
      };
      // An answer cut at its limit is asked for once more, with twice the
      // room.
      try {
        return await call(request.maxTokens);
      } catch (error) {
        if (!(error instanceof OutputTruncatedError)) throw error;
        return call(request.maxTokens * 2);
      }
    },

    async runAgent({ purpose, ...request }) {
      await announce(providerPackage, request.role);
      const result = await providerPackage.runAgent(guard(request));
      for (const usage of result.usages) {
        await recordUsage(purpose, request.role, usage);
      }
      return result;
    },

    async searchWeb({ purpose, ...request }) {
      const research = await researchPackage();
      await announce(research, request.role);
      const result = await research.searchWeb(guard(request));
      for (const usage of result.usages) {
        await recordUsage(purpose, request.role, usage, research.provider);
      }
      return result;
    },
  };
}
