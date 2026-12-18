import { vi } from "vitest";

import type {
  AiAgentRequest,
  AiRole,
  AiUsage,
  ProviderPackage,
} from "@repo/api/domains/ai/providers/provider-package";

export const fakeUsage = (model = "claude-haiku-5-5"): AiUsage => ({
  model,
  inputTokens: 100,
  outputTokens: 10,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
});

/**
 * A provider package for tests: no network, scripted answers. `agent` plays
 * the model in a tool loop: it may call the request's tools through
 * `callTool`, which runs the real handlers (and their validations).
 * `as` stands it in for another provider's package: usages report its
 * models.
 */
export function fakeProviderPackage(
  script: {
    object?: (request: { system: string; purpose?: string }) => unknown;
    text?: (request: { system: string }) => string;
    agent?: (
      request: AiAgentRequest,
      callTool: (name: string, input: unknown) => Promise<string>
    ) => Promise<string>;
    search?: (request: { system: string }) => {
      text: string;
      sources: Array<{ url: string; title: string }>;
    };
  },
  as: Pick<ProviderPackage, "provider" | "models"> = {
    provider: "anthropic",
    models: {
      classification: "claude-haiku-5-5",
      writing: "claude-sonnet-5-5",
      maximum: "claude-opus-5-5",
      research: "claude-sonnet-5-5",
    },
  }
) {
  const model = (role: AiRole) => as.models[role];
  const generateObject = vi.fn(async (request: { system: string }) => ({
    object: (await script.object?.(request)) as never,
    usage: fakeUsage(model("classification")),
  }));
  const generateText = vi.fn(async (request: { system: string }) => ({
    text: script.text?.(request) ?? "",
    usage: fakeUsage(model("writing")),
  }));
  const runAgent = vi.fn(async (request: AiAgentRequest) => {
    const callTool = async (name: string, input: unknown) => {
      const tool = request.tools.find((candidate) => candidate.name === name);
      if (!tool) throw new Error(`No tool ${name}`);
      return tool.handler(tool.schema.parse(input));
    };
    const text = (await script.agent?.(request, callTool)) ?? "";
    return { text, usages: [fakeUsage(model("writing"))] };
  });

  const searchWeb = vi.fn(async (request: { system: string }) => ({
    ...(script.search?.(request) ?? { text: "", sources: [] }),
    usages: [fakeUsage(model("research"))],
  }));

  const validateKey = vi.fn((_role?: AiRole) => Promise.resolve());

  // The mocks see the whole prompt in one `system`: the call's
  // instructions, then the shared material (`context`). Real packages send
  // the material first, for the cache; scripts here tell calls apart by
  // how their instructions start.
  const whole = <R extends { context?: string; system: string }>({
    context,
    ...request
  }: R) =>
    ({
      ...request,
      system: context ? `${request.system}\n\n${context}` : request.system,
    }) as unknown as R;
  const providerPackage: ProviderPackage = {
    ...as,
    validateKey,
    generateObject: (request) => generateObject(whole(request)),
    generateText: (request) => generateText(whole(request)),
    runAgent: (request) => runAgent(whole(request)),
    searchWeb: (request) => searchWeb(whole(request)),
  };
  return {
    providerPackage,
    validateKey,
    generateObject,
    generateText,
    runAgent,
    searchWeb,
  };
}
