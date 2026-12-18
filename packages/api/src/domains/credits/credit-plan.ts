import { AiKeysRepository } from "@repo/api/domains/ai/ai-keys-repository";
import { BillingRepository } from "@repo/api/domains/billing/billing-repository";
import type { DbClient } from "@repo/api/tools/db-client";

import { CreditsRepository } from "./credits-repository";

/**
 * The user's plan (billing spec, "Plans and AI funding"): the credit or
 * the own-key subscription through a live Stripe subscription or, for a
 * user without one, a courtesy grant; else Free. `carryover` is a credit
 * subscription the own-key one replaced, while its paid period still
 * grants credits; it keeps granting if the user switches back to credits.
 */
export async function currentPlan(db: DbClient, userId: string, now: Date) {
  const billing = new BillingRepository(db);
  const subscription = await billing.findLiveSubscription(userId, now);
  const courtesy = subscription
    ? null
    : await new CreditsRepository(db).activeCourtesy(userId, now);
  const ownKey = subscription?.plan === "own_key";
  // A credit courtesy works as an own-key one while a key is saved
  // (billing spec, "Courtesy plan").
  const courtesyActsAs = courtesy
    ? courtesy.kind === "own_key" ||
      (await new AiKeysRepository(db).listByUserId(userId)).length > 0
      ? ("own_key" as const)
      : ("credits" as const)
    : null;
  return {
    subscription,
    courtesy,
    courtesyActsAs,
    carryover: subscription ? await billing.findCarryover(userId, now) : null,
    kind: subscription
      ? ownKey
        ? ("own_key" as const)
        : ("subscription" as const)
      : courtesy
        ? ("courtesy" as const)
        : ("free" as const),
  };
}

/** Billing spec: the own-key subscription and the courtesy plan use a key. */
export const planUsesKey = (kind: PlanKind) =>
  kind === "own_key" || kind === "courtesy";

export type PlanKind = Awaited<ReturnType<typeof currentPlan>>["kind"];

/** `months` calendar months after `date`, its day clamped to the month's end. */
function addMonths(date: Date, months: number) {
  const target = new Date(date);
  target.setUTCDate(1);
  target.setUTCMonth(target.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)
  ).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return target;
}

/**
 * The billing month `now` falls in within a paid period (billing spec,
 * "Credit expiry": monthly credits expire at the end of each billing
 * month). A monthly invoice pays for one month; an annual one's year is
 * split into months from its start. Null outside the paid period.
 */
export function paidMonth(
  period: { start: Date; end: Date },
  now: Date
): { start: Date; end: Date } | null {
  if (now < period.start || now >= period.end) return null;
  let month = 0;
  while (addMonths(period.start, month + 1) <= now) month += 1;
  const end = addMonths(period.start, month + 1);
  return {
    start: addMonths(period.start, month),
    end: end < period.end ? end : period.end,
  };
}
