import { z } from "zod";

import {
  aiKeyStatusSchema,
  aiProviderSchema,
} from "@repo/api/domains/ai/schemas/ai-keys";
import { createPaginationOutputSchema } from "@repo/api/utils/schemas/pagination";

/**
 * Where a lot of credits comes from (billing spec, "Credit ledger"). Plan
 * lots (the month's free, courtesy or subscription credits) are spent
 * first and expire at the end of the month; stored lots (welcome credits,
 * packs) after them.
 */
export const creditSourceSchema = z.enum([
  "welcome",
  "monthly_free",
  "courtesy",
  "subscription",
  "pack",
]);
export type CreditSource = z.infer<typeof creditSourceSchema>;

export const planSources: CreditSource[] = [
  "monthly_free",
  "courtesy",
  "subscription",
];

/**
 * Which subscription a courtesy grant gives without payment (billing spec,
 * "Courtesy plan"). A credit courtesy with a key saved works as an own-key
 * one: `actsAs` in the plan.
 */
export const courtesyKindSchema = z.enum(["credits", "own_key"]);
export type CourtesyKind = z.infer<typeof courtesyKindSchema>;

/** What a lot may pay for: anything, or fit checks only (Free's monthly). */
export const creditScopeSchema = z.enum(["any", "fit_check"]);
export type CreditScope = z.infer<typeof creditScopeSchema>;

/** An append-only ledger entry; a lot's balance is the sum of its entries. */
export const creditEntryKindSchema = z.enum([
  "grant",
  "reserve",
  "release",
  "debit",
  "refund",
]);
export type CreditEntryKind = z.infer<typeof creditEntryKindSchema>;

export const creditSummarySchema = z.object({
  // Free, a subscription (credit or own-key) or a courtesy grant.
  plan: z.enum(["free", "subscription", "own_key", "courtesy"]),
  // What the user can still spend now, plan and stored credits together.
  available: z.number().int(),
  reserved: z.number().int(),
  lots: z.array(
    z.object({
      source: creditSourceSchema,
      scope: creditScopeSchema,
      remaining: z.number().int(),
      expiresAt: z.date().nullable(),
    })
  ),
  // The resume the user came for (billing spec, "Credit reserve").
  reserve: z.number().int(),
  // The balance approaches the reserve: the interview wraps up.
  nearReserve: z.boolean(),
  // "Up to N credits" for the usual actions: the resume at the user's
  // usual choices (their last resume's, else Quick and standard); its
  // `resumeBase` is at Quick and standard, which the dialogs scale.
  estimates: z.object({
    resume: z.number().int(),
    resumeBase: z.number().int(),
    coverLetter: z.number().int(),
    linkedin: z.number().int(),
    fitCheck: z.number().int(),
    adaptation: z.number().int(),
    reReview: z.number().int(),
    reReviewParallel: z.number().int(),
    research: z.number().int(),
    styleProfile: z.number().int(),
    motivationTurn: z.number().int(),
    agentMessage: z.number().int(),
    sourceImport: z.number().int(),
  }),
  courtesy: z
    .object({
      kind: courtesyKindSchema,
      // How it works now: a credit courtesy with a key acts as own-key.
      actsAs: courtesyKindSchema,
      endsAt: z.date().nullable(),
    })
    .nullable(),
  // Key funding (billing spec, "Credit meter"): what the user's key spent
  // this month, as an estimate; credits stand as a reserve.
  key: z
    .object({
      status: aiKeyStatusSchema,
      paysNext: z.boolean(),
      spentThisMonthUsd: z.number(),
      // What finishing the task the key stopped may cost in credits.
      stoppedTaskEstimate: z.number().int().nullable(),
      // The active key's provider, and whether it may run the maximum
      // writing level (a Gemini free-tier key has no Carbon).
      provider: aiProviderSchema,
      maximumAvailable: z.boolean(),
      // Another saved key that works: “Finish with the other key”
      // (ADR 0015) makes it the active one.
      otherKey: z.object({ provider: aiProviderSchema }).nullable(),
    })
    .nullable(),
  // On a paid plan: stored credits waiting for "Finish with credits".
  storedLocked: z.number().int(),
});
export type CreditSummary = z.infer<typeof creditSummarySchema>;

/** A courtesy grant as the admin page lists it. */
export const courtesyGrantSchema = z.object({
  id: z.string().uuid(),
  email: z.string(),
  fullName: z.string(),
  kind: courtesyKindSchema,
  endsAt: z.date().nullable(),
  endedAt: z.date().nullable(),
  createdAt: z.date(),
  active: z.boolean(),
});
export type CourtesyGrant = z.infer<typeof courtesyGrantSchema>;

/**
 * An account as the admin's user list shows it: its plan and, since the
 * own-key and courtesy plans run on one, the state of the user's key.
 */
export const adminUserSchema = z.object({
  userId: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  createdAt: z.date(),
  plan: z.enum(["free", "subscription", "own_key", "courtesy"]),
  // Null without a key.
  keyStatus: aiKeyStatusSchema.nullable(),
});
export type AdminUser = z.infer<typeof adminUserSchema>;

export const adminUsersSchema = createPaginationOutputSchema({
  dataSchema: adminUserSchema,
});
export type AdminUsers = z.infer<typeof adminUsersSchema>;
