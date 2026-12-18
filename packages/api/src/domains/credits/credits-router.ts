import { z } from "zod";

import { env } from "@repo/common/env/web.env";
import { db } from "@repo/api/tools/db";
import { ok, okSchema, openApiMeta } from "@repo/api/tools/openapi";
import {
  adminProcedure,
  createTRPCRouter,
  isAdmin,
  userProcedure,
} from "@repo/api/tools/trpc";
import { paginationParamsSchema } from "@repo/api/utils/schemas/pagination";

import { CreditsService } from "./credits-service";
import {
  adminUserSchema,
  adminUsersSchema,
  courtesyGrantSchema,
  courtesyKindSchema,
  creditSummarySchema,
} from "./schemas/credits";
import {
  platformUsageSchema,
  platformUsageUsersSchema,
  usageOperationsSchema,
  usageStatementSchema,
} from "./schemas/usage-statement";

export const creditsRouter = createTRPCRouter({
  summary: userProcedure
    .meta(
      openApiMeta(
        "credits",
        "GET",
        "/credits",
        "Returns the credit meter: balance by source and expiry, reserve and estimates"
      )
    )
    .input(z.object({}))
    .output(creditSummarySchema)
    .query(({ ctx }) => new CreditsService(db).summary(ctx.userId)),

  usageStatement: userProcedure
    .meta(
      openApiMeta(
        "credits",
        "GET",
        "/credits/usage",
        "Returns the usage statement's totals by payer and averages per kind of AI operation in a window"
      )
    )
    .input(
      z.object({
        from: z.coerce.date().optional(),
        to: z.coerce.date().optional(),
      })
    )
    .output(usageStatementSchema)
    .query(({ ctx, input }) =>
      new CreditsService(db).usageStatement(ctx.userId, {
        ...input,
        showsPlatformCost: env.USAGE_STATEMENT_SHOWS_PLATFORM_COST,
      })
    ),

  usageOperations: userProcedure
    .meta(
      openApiMeta(
        "credits",
        "GET",
        "/credits/usage/operations",
        "Returns a page of the usage statement's AI operations: who paid, tokens and credits, by model"
      )
    )
    .input(
      paginationParamsSchema.extend({
        from: z.coerce.date().optional(),
        to: z.coerce.date().optional(),
      })
    )
    .output(usageOperationsSchema)
    .query(({ ctx, input }) =>
      new CreditsService(db).usageOperations(ctx.userId, {
        ...input,
        showsPlatformCost: env.USAGE_STATEMENT_SHOWS_PLATFORM_COST,
      })
    ),

  platformUsage: adminProcedure
    .meta(
      openApiMeta(
        "credits",
        "GET",
        "/admin/usage",
        "Returns the usage statement over every user, with averages per operation and per model (admin only)"
      )
    )
    .input(
      z.object({
        from: z.coerce.date().optional(),
        to: z.coerce.date().optional(),
      })
    )
    .output(platformUsageSchema)
    .query(({ input }) => new CreditsService(db).platformUsage(input)),

  platformUsageUsers: adminProcedure
    .meta(
      openApiMeta(
        "credits",
        "GET",
        "/admin/usage/users",
        "Returns a page of every user's spending in a window, the biggest first, filtered by name or email (admin only)"
      )
    )
    .input(
      paginationParamsSchema.extend({
        from: z.coerce.date().optional(),
        to: z.coerce.date().optional(),
        search: z.string().max(200).optional(),
      })
    )
    .output(platformUsageUsersSchema)
    .query(({ input }) => new CreditsService(db).platformUsageUsers(input)),

  adminUsers: adminProcedure
    .meta(
      openApiMeta(
        "credits",
        "GET",
        "/admin/users",
        "Returns a page of the accounts, newest first, with their plan and key, found by name or email (admin only)"
      )
    )
    .input(
      paginationParamsSchema.extend({
        search: z.string().max(200).optional(),
        plan: adminUserSchema.shape.plan.optional(),
      })
    )
    .output(adminUsersSchema)
    .query(({ input }) => new CreditsService(db).adminUsers(input)),

  listCourtesyGrants: adminProcedure
    .meta(
      openApiMeta(
        "credits",
        "GET",
        "/admin/courtesy-grants",
        "Lists every courtesy grant (admin only)"
      )
    )
    .input(z.object({}))
    .output(z.array(courtesyGrantSchema))
    .query(() => new CreditsService(db).listCourtesyGrants()),

  grantCourtesy: adminProcedure
    .meta(
      openApiMeta(
        "credits",
        "POST",
        "/admin/courtesy-grants",
        "Grants a subscription (credits or own key) to a user without payment (admin only)"
      )
    )
    .input(
      z.object({
        email: z.string().email(),
        kind: courtesyKindSchema,
        endsAt: z.coerce.date().nullable(),
      })
    )
    .output(okSchema)
    .mutation(async ({ ctx, input }) => {
      await new CreditsService(db).grantCourtesy({
        adminUserId: ctx.userId,
        ...input,
      });
      return ok;
    }),

  endCourtesy: adminProcedure
    .meta(
      openApiMeta(
        "credits",
        "POST",
        "/admin/courtesy-grants/by-id/{courtesyGrantId}/end",
        "Ends a courtesy grant now (admin only)"
      )
    )
    .input(z.object({ courtesyGrantId: z.string().uuid() }))
    .output(okSchema)
    .mutation(async ({ input }) => {
      await new CreditsService(db).endCourtesy(input);
      return ok;
    }),

  confirmStoredCredits: userProcedure
    .meta(
      openApiMeta(
        "credits",
        "POST",
        "/credits/confirm-stored",
        "Finish with credits: agrees to spend stored credits this month"
      )
    )
    .input(z.object({}))
    .output(okSchema)
    .mutation(async ({ ctx }) => {
      await new CreditsService(db).confirmStoredCredits(ctx.userId);
      return ok;
    }),

  // Whether to show the admin page's link.
  isAdmin: userProcedure
    .input(z.object({}))
    .output(z.boolean())
    .query(({ ctx }) => isAdmin(ctx.session.userId)),
});
