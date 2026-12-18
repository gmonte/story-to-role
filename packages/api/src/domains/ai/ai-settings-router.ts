import { z } from "zod";

import { db } from "@repo/api/tools/db";
import { ok, okSchema, openApiMeta } from "@repo/api/tools/openapi";
import { adminProcedure, createTRPCRouter } from "@repo/api/tools/trpc";

import { AiSettingsService } from "./ai-settings-service";
import { aiProviderSchema } from "./schemas/ai-keys";
import { aiProviderSettingsSchema } from "./schemas/ai-settings";

export const aiSettingsRouter = createTRPCRouter({
  get: adminProcedure
    .meta(
      openApiMeta(
        "ai-settings",
        "GET",
        "/admin/ai-providers",
        "Returns the default AI provider, the ones available here and the per-user assignments (admin only)"
      )
    )
    .input(z.object({}))
    .output(aiProviderSettingsSchema)
    .query(() => new AiSettingsService(db).get()),

  setDefault: adminProcedure
    .meta(
      openApiMeta(
        "ai-settings",
        "PUT",
        "/admin/ai-providers/default",
        "Sets the provider StoryToRole's key runs on by default (admin only)"
      )
    )
    .input(z.object({ provider: aiProviderSchema }))
    .output(okSchema)
    .mutation(async ({ ctx, input }) => {
      await new AiSettingsService(db).setDefault({
        adminUserId: ctx.userId,
        provider: input.provider,
      });
      return ok;
    }),

  assign: adminProcedure
    .meta(
      openApiMeta(
        "ai-settings",
        "POST",
        "/admin/ai-providers/assignments",
        "Assigns a provider to a user by email, instead of the default (admin only)"
      )
    )
    .input(z.object({ email: z.string().email(), provider: aiProviderSchema }))
    .output(okSchema)
    .mutation(async ({ ctx, input }) => {
      await new AiSettingsService(db).assign({
        adminUserId: ctx.userId,
        ...input,
      });
      return ok;
    }),

  unassign: adminProcedure
    .meta(
      openApiMeta(
        "ai-settings",
        "DELETE",
        "/admin/ai-providers/assignments/by-id/{userId}",
        "Removes a user's assigned provider: they follow the default again (admin only)"
      )
    )
    .input(z.object({ userId: z.uuid() }))
    .output(okSchema)
    .mutation(async ({ input }) => {
      await new AiSettingsService(db).unassign(input.userId);
      return ok;
    }),
});
