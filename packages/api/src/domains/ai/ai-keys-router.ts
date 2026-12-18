import { z } from "zod";

import { db } from "@repo/api/tools/db";
import { ok, okSchema, openApiMeta } from "@repo/api/tools/openapi";
import {
  createTRPCRouter,
  rateLimited,
  userProcedure,
} from "@repo/api/tools/trpc";

import { AiKeysService } from "./ai-keys-service";
import {
  aiKeyStatusSchema,
  aiKeyViewSchema,
  aiProviderSchema,
} from "./schemas/ai-keys";

export const aiKeysRouter = createTRPCRouter({
  get: userProcedure
    .meta(
      openApiMeta(
        "ai-keys",
        "GET",
        "/ai-keys/active",
        "Returns the user's active provider key (its last characters only)"
      )
    )
    .input(z.object({}))
    .output(aiKeyViewSchema.nullable())
    .query(({ ctx }) => new AiKeysService(db).get(ctx.userId)),

  list: userProcedure
    .meta(
      openApiMeta(
        "ai-keys",
        "GET",
        "/ai-keys",
        "Lists the user's provider keys, one per provider (last characters only)"
      )
    )
    .input(z.object({}))
    .output(z.array(aiKeyViewSchema))
    .query(({ ctx }) => new AiKeysService(db).list(ctx.userId)),

  save: userProcedure
    .use(rateLimited("taskStart"))
    .meta(
      openApiMeta(
        "ai-keys",
        "PUT",
        "/ai-keys",
        "Validates and saves the user's key for a provider"
      )
    )
    .input(
      z.object({
        provider: aiProviderSchema,
        apiKey: z.string().trim().min(20).max(300),
      })
    )
    .output(
      z.object({ status: aiKeyStatusSchema, maximumAvailable: z.boolean() })
    )
    .mutation(({ ctx, input }) =>
      new AiKeysService(db).save({ userId: ctx.userId, ...input })
    ),

  activate: userProcedure
    .meta(
      openApiMeta(
        "ai-keys",
        "POST",
        "/ai-keys/activate",
        "Makes the provider's saved key the one key-funded calls run on"
      )
    )
    .input(z.object({ provider: aiProviderSchema }))
    .output(okSchema)
    .mutation(async ({ ctx, input }) => {
      await new AiKeysService(db).activate(ctx.userId, input.provider);
      return ok;
    }),

  recheck: userProcedure
    .use(rateLimited("taskStart"))
    .meta(
      openApiMeta(
        "ai-keys",
        "POST",
        "/ai-keys/recheck",
        "Checks a saved key again (the active one by default) after it ran out of credit or was refused"
      )
    )
    .input(z.object({ provider: aiProviderSchema.optional() }))
    .output(z.object({ status: aiKeyStatusSchema }))
    .mutation(({ ctx, input }) =>
      new AiKeysService(db).recheck(ctx.userId, input.provider)
    ),

  remove: userProcedure
    .meta(
      openApiMeta(
        "ai-keys",
        "DELETE",
        "/ai-keys",
        "Deletes the user's key for a provider"
      )
    )
    .input(z.object({ provider: aiProviderSchema }))
    .output(okSchema)
    .mutation(async ({ ctx, input }) => {
      await new AiKeysService(db).remove(ctx.userId, input.provider);
      return ok;
    }),
});
