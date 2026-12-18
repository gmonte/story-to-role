import { APICallError, RetryError } from "ai";
import { MockLanguageModelV3 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { createGooglePackage } from "./google-package";
import {
  KeyUnusableError,
  OutputTruncatedError,
  ToolRefusal,
} from "./provider-package";

type Generate = MockLanguageModelV3["doGenerate"];

// What each model call answers, in order; the model ids asked for.
let answers: Array<Parameters<typeof respond>[0] | Error> = [];
const asked: string[] = [];
const calls: unknown[] = [];

vi.mock("@ai-sdk/google", () => ({
  createGoogleGenerativeAI: () => (modelId: string) => {
    asked.push(modelId);
    return new MockLanguageModelV3({
      modelId,
      doGenerate: (async (options) => {
        calls.push(options);
        const next = answers.shift();
        if (!next) throw new Error("No scripted answer left");
        if (next instanceof Error) throw next;
        return respond(next, modelId);
      }) as Generate,
    });
  },
}));

function respond(
  answer: {
    text?: string;
    toolCalls?: Array<{ name: string; input: unknown }>;
    finish?: "stop" | "length" | "tool-calls";
  },
  modelId: string
) {
  const content = [
    ...(answer.text !== undefined
      ? [{ type: "text" as const, text: answer.text }]
      : []),
    ...(answer.toolCalls ?? []).map((call, index) => ({
      type: "tool-call" as const,
      toolCallId: `call-${index}`,
      toolName: call.name,
      input: JSON.stringify(call.input),
    })),
  ];
  return {
    content,
    finishReason: {
      unified: answer.finish ?? (answer.toolCalls ? "tool-calls" : "stop"),
      raw: undefined,
    },
    usage: {
      inputTokens: { total: 100, noCache: 80, cacheRead: 20, cacheWrite: 0 },
      outputTokens: { total: 10, text: 10, reasoning: 0 },
    },
    response: { modelId },
    warnings: [],
  };
}

const apiError = (statusCode: number, responseBody: string) =>
  new APICallError({
    message: "Gemini API error",
    url: "https://generativelanguage.googleapis.com",
    requestBodyValues: {},
    statusCode,
    responseBody,
    isRetryable: false,
  });

const base = {
  system: "Judge.",
  messages: [{ role: "user" as const, content: "Go." }],
  maxTokens: 500,
};

describe("the Google package", () => {
  const ai = createGooglePackage({ apiKey: "test-key" });

  beforeEach(() => {
    answers = [];
    asked.length = 0;
    calls.length = 0;
  });

  it("writes on the role's model and reports its usage", async () => {
    answers = [{ text: "Hello." }];
    const result = await ai.generateText({ ...base, role: "writing" });
    expect(result.text).toBe("Hello.");
    expect(asked).toEqual(["gemini-4-hydrogen"]);
    expect(result.usage).toEqual({
      model: "gemini-4-hydrogen",
      inputTokens: 100,
      outputTokens: 10,
      cacheReadTokens: 20,
      cacheWriteTokens: 0,
    });
  });

  it("thinks at the role's level, within the answer's budget plus room", async () => {
    answers = [{ text: "ok" }];
    await ai.generateText({ ...base, role: "classification" });
    expect(calls[0]).toMatchObject({
      maxOutputTokens: 2_500,
      providerOptions: {
        google: { thinkingConfig: { thinkingLevel: "low" } },
      },
    });
  });

  it("sends the shared material before the call's instructions", async () => {
    answers = [{ text: "ok" }];
    await ai.generateText({
      ...base,
      role: "writing",
      context: "The profile.",
      system: "Write.",
    });
    expect(JSON.stringify(calls[0])).toContain("The profile.\\n\\nWrite.");
  });

  it("answers a structured request, or null when it doesn't match", async () => {
    const schema = z.object({ ok: z.boolean() });
    answers = [{ text: '{"ok":true}' }, { text: '{"nope":1}' }];
    const first = await ai.generateObject({
      ...base,
      role: "classification",
      schema,
    });
    expect(first.object).toEqual({ ok: true });
    expect(first.usage.model).toBe("gemini-3.5-flash-lite");
    const second = await ai.generateObject({
      ...base,
      role: "classification",
      schema,
    });
    expect(second.object).toBeNull();
  });

  it("reports an answer cut at its limit, with what it spent", async () => {
    answers = [{ text: '{"ok":', finish: "length" }];
    const error = await ai
      .generateObject({
        ...base,
        role: "writing",
        schema: z.object({ ok: z.boolean() }),
      })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OutputTruncatedError);
    expect((error as OutputTruncatedError).usage.outputTokens).toBe(10);
  });

  it("runs the tool loop, sending a refusal back to the model", async () => {
    const handler = vi.fn(async (input: unknown) => {
      if ((input as { name: string }).name === "bad") {
        throw new ToolRefusal("Not that one.");
      }
      return "Saved.";
    });
    answers = [
      { toolCalls: [{ name: "save", input: { name: "bad" } }] },
      { toolCalls: [{ name: "save", input: { name: "good" } }] },
      { text: "Done." },
    ];
    const result = await ai.runAgent({
      ...base,
      role: "writing",
      maxIterations: 5,
      tools: [
        {
          name: "save",
          description: "Saves.",
          schema: z.object({ name: z.string() }),
          handler,
        },
      ],
    });
    expect(result.text).toBe("Done.");
    expect(result.usages).toHaveLength(3);
    expect(handler).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(calls[1])).toContain("Not that one.");
  });

  it("fails the call when a tool breaks for any other reason", async () => {
    answers = [{ toolCalls: [{ name: "save", input: { name: "x" } }] }];
    await expect(
      ai.runAgent({
        ...base,
        role: "writing",
        maxIterations: 5,
        tools: [
          {
            name: "save",
            description: "Saves.",
            schema: z.object({ name: z.string() }),
            handler: () => Promise.reject(new Error("database down")),
          },
        ],
      })
    ).rejects.toThrow("database down");
  });

  it("names a refused key and an exhausted quota, not a passing limit", async () => {
    const outcome = async (error: Error) => {
      answers = [error];
      return ai
        .generateText({ ...base, role: "writing" })
        .catch((caught: unknown) => caught);
    };
    const refused = await outcome(
      apiError(
        400,
        '{"error":{"status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}'
      )
    );
    expect(refused).toEqual(new KeyUnusableError("refused", "google"));
    const daily = await outcome(
      apiError(
        429,
        '{"error":{"message":"Quota exceeded for metric generate_content_free_tier_requests, limit: GenerateRequestsPerDayPerProjectPerModel"}}'
      )
    );
    expect(daily).toEqual(new KeyUnusableError("out_of_credit", "google"));
    const prepaid = await outcome(
      apiError(
        402,
        '{"error":{"code":402,"message":"Your prepayment credits are depleted.","status":"RESOURCE_EXHAUSTED"}}'
      )
    );
    expect(prepaid).toEqual(new KeyUnusableError("out_of_credit", "google"));
    const perMinute = await outcome(
      apiError(
        429,
        '{"error":{"message":"Quota exceeded: GenerateRequestsPerMinutePerProjectPerModel"}}'
      )
    );
    expect(perMinute).not.toBeInstanceOf(KeyUnusableError);
    // After the SDK's own retries, the last error still names the key.
    const retried = await outcome(
      new RetryError({
        message: "Failed after 3 attempts.",
        reason: "maxRetriesExceeded",
        errors: [
          apiError(
            429,
            '{"error":{"message":"limit: GenerateRequestsPerDayPerProjectPerModel"}}'
          ),
        ],
      })
    );
    expect(retried).toEqual(new KeyUnusableError("out_of_credit", "google"));
  });

  it("has no web search: research runs on another package", async () => {
    await expect(
      ai.searchWeb({ ...base, role: "research", maxSearches: 3 })
    ).rejects.toThrow("no research role");
  });
});
