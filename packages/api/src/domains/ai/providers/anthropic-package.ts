import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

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

const models: Record<AiRole, string> = {
  classification: "claude-haiku-5-5",
  writing: "claude-sonnet-5-5",
  maximum: "claude-opus-5-5",
  // Company research: the only role with web access (web search).
  research: "claude-sonnet-5-5",
};

/** US$ per million tokens (billing spec, "Cost model"; Claude API prices). */
export const anthropicPrices: Record<string, ModelPrice> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.2 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
};

// How many times a paused server-side search turn is sent back.
const maxSearchResumes = 3;

// Classification wants a quick verdict; writing and the maximum level think
// as the model sees fit.
const effortByRole = {
  classification: "low",
  writing: "medium",
  maximum: "high",
  research: "medium",
} as const;

// The model thinks before it answers, and its thinking counts against
// max_tokens: a limit sized for the answer alone left long answers cut
// mid-JSON. Each call keeps its answer budget and gets this much more;
// tokens are billed as used, so the room costs nothing unspent.
const thinkingRoom = {
  classification: 2_000,
  writing: 8_000,
  maximum: 16_000,
  research: 8_000,
} as const;

function toUsage(model: string, usage: Anthropic.Usage): AiUsage {
  const cacheRead = usage.cache_read_input_tokens ?? 0;
  const cacheWrite = usage.cache_creation_input_tokens ?? 0;
  return {
    model,
    // Anthropic counts cached tokens apart from input_tokens; AiUsage's
    // input is the whole prompt, its cached part counted inside it.
    inputTokens: usage.input_tokens + cacheRead + cacheWrite,
    outputTokens: usage.output_tokens,
    cacheReadTokens: usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
  };
}

function toAnthropicTool(tool: AiTool): Anthropic.Tool {
  const { $schema: _ignored, ...inputSchema } = z.toJSONSchema(tool.schema) as {
    $schema?: string;
  } & Anthropic.Tool.InputSchema;
  return {
    name: tool.name,
    description: tool.description,
    input_schema: inputSchema,
  };
}

async function runTool(
  tool: AiTool | undefined,
  input: unknown
): Promise<{ content: string; isError: boolean }> {
  if (!tool) return { content: "Unknown tool.", isError: true };

  const parsed = tool.schema.safeParse(input);
  if (!parsed.success) {
    return {
      content: `Invalid input: ${z.prettifyError(parsed.error)}`,
      isError: true,
    };
  }
  try {
    return { content: await tool.handler(parsed.data), isError: false };
  } catch (error) {
    if (error instanceof ToolRefusal) {
      return { content: error.message, isError: true };
    }
    throw error;
  }
}

function toParams(request: AiTextRequest) {
  return {
    model: models[request.role],
    max_tokens: request.maxTokens + thinkingRoom[request.role],
    // The shared material first, cached for the task's next calls (5
    // minutes, renewed on each read); the call's own instructions after.
    system: request.context
      ? [
          {
            type: "text" as const,
            text: request.context,
            cache_control: { type: "ephemeral" as const },
          },
          { type: "text" as const, text: request.system },
        ]
      : request.system,
    messages: request.messages,
    output_config: { effort: effortByRole[request.role] },
  };
}

/**
 * A provider error that means the key itself is the problem: refused
 * (invalid, revoked, no permission) or out of credit.
 */
function keyError(error: unknown) {
  if (!(error instanceof Anthropic.APIError)) return null;
  const body = error.error as { error?: { type?: string; message?: string } };
  const type = body?.error?.type;
  const message = body?.error?.message ?? "";
  if (error.status === 401 || error.status === 403) {
    return new KeyUnusableError("refused", "anthropic");
  }
  if (type === "billing_error" || /credit balance/i.test(message)) {
    return new KeyUnusableError("out_of_credit", "anthropic");
  }
  return null;
}

/** Every call of the package reports an unusable key the same way. */
function withKeyErrors(target: ProviderPackage): ProviderPackage {
  const attempt = async <R>(call: () => Promise<R>) => {
    try {
      return await call();
    } catch (error) {
      throw keyError(error) ?? error;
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
 * The default package, paid with StoryToRole's key for credit-funded users or
 * with the user's own key when they bring one.
 */
export function createAnthropicPackage({
  apiKey,
}: {
  apiKey: string;
}): ProviderPackage {
  const client = new Anthropic({ apiKey });

  return withKeyErrors({
    provider: "anthropic",
    models,

    async validateKey(role = "classification") {
      // One output token: proves both the key and that it has credit, at a
      // negligible cost.
      await client.messages.create({
        model: models[role],
        max_tokens: 1,
        messages: [{ role: "user", content: "Hi" }],
      });
    },

    async generateText(request) {
      const response = await client.messages.create(toParams(request));
      const text = response.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("");

      return { text, usage: toUsage(response.model, response.usage) };
    },

    async runAgent(request) {
      const tools = request.tools.map(toAnthropicTool);
      const messages: Anthropic.MessageParam[] = [...request.messages];
      const usages: AiUsage[] = [];

      for (let iteration = 0; iteration < request.maxIterations; iteration++) {
        const response = await client.messages.create({
          ...toParams(request),
          messages,
          tools,
        });
        usages.push(toUsage(response.model, response.usage));

        const toolUses = response.content.filter(
          (block): block is Anthropic.ToolUseBlock => block.type === "tool_use"
        );
        if (response.stop_reason !== "tool_use" || toolUses.length === 0) {
          const text = response.content
            .flatMap((block) => (block.type === "text" ? [block.text] : []))
            .join("");
          return { text, usages };
        }

        // The whole assistant turn goes back unchanged (thinking included).
        messages.push({ role: "assistant", content: response.content });
        const results: Anthropic.ToolResultBlockParam[] = [];
        for (const toolUse of toolUses) {
          const result = await runTool(
            request.tools.find((tool) => tool.name === toolUse.name),
            toolUse.input
          );
          results.push({
            type: "tool_result",
            tool_use_id: toolUse.id,
            content: result.content,
            is_error: result.isError,
          });
        }
        messages.push({ role: "user", content: results });
      }

      throw new Error("The agent did not finish within its iteration limit");
    },

    async searchWeb(request) {
      const messages: Anthropic.MessageParam[] = [...request.messages];
      const usages: AiUsage[] = [];
      const sources = new Map<string, string>();
      const texts: string[] = [];
      // A long server-side search pauses; sending the turn back resumes it.
      for (let resume = 0; resume <= maxSearchResumes; resume++) {
        const response = await client.messages.create({
          ...toParams(request),
          messages,
          tools: [
            {
              type: "web_search_20260209",
              name: "web_search",
              max_uses: request.maxSearches,
              // Results come back as blocks here, so every page is known
              // (none hidden behind a code execution step).
              allowed_callers: ["direct"],
            },
          ],
        });
        usages.push(toUsage(response.model, response.usage));
        for (const block of response.content) {
          if (
            block.type === "web_search_tool_result" &&
            Array.isArray(block.content)
          ) {
            block.content.forEach((result) =>
              sources.set(result.url, result.title)
            );
          }
          if (block.type === "text") {
            for (const citation of block.citations ?? []) {
              if (citation.type === "web_search_result_location") {
                sources.set(citation.url, citation.title ?? citation.url);
              }
            }
          }
        }
        // Text written before a pause counts as much as after it.
        texts.push(
          ...response.content.flatMap((block) =>
            block.type === "text" ? [block.text] : []
          )
        );
        if (response.stop_reason !== "pause_turn") {
          return {
            text: texts.join(""),
            sources: [...sources].map(([url, title]) => ({ url, title })),
            usages,
          };
        }
        messages.push({ role: "assistant", content: response.content });
      }
      throw new Error("The web search did not finish within its resumes");
    },

    async generateObject(request) {
      const params = toParams(request);
      // Streamed and gathered: a long output (a profile's first draft)
      // would exceed the time a plain request may take.
      const stream = client.messages.stream({
        ...params,
        output_config: {
          ...params.output_config,
          format: zodOutputFormat(request.schema),
        },
      });
      // The SDK parses the answer before handing it over, so a cut one
      // fails as bad JSON: the stop reason, read on the way, names it.
      const last: { stopReason?: string | null; usage?: AiUsage } = {};
      stream.on("streamEvent", (event, snapshot) => {
        if (event.type !== "message_delta") return;
        last.stopReason = event.delta.stop_reason;
        last.usage = toUsage(snapshot.model, snapshot.usage);
      });
      let response;
      try {
        response = await stream.finalMessage();
      } catch (error) {
        if (last.stopReason === "max_tokens" && last.usage) {
          throw new OutputTruncatedError(last.usage);
        }
        throw error;
      }
      if (response.stop_reason === "max_tokens") {
        throw new OutputTruncatedError(toUsage(response.model, response.usage));
      }

      return {
        object: response.parsed_output ?? null,
        usage: toUsage(response.model, response.usage),
      };
    },
  });
}
