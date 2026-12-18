import { randomBytes } from "node:crypto";

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AiKeysRepository } from "@repo/api/domains/ai/ai-keys-repository";
import { AiKeysService } from "@repo/api/domains/ai/ai-keys-service";
import { KeyUnusableError } from "@repo/api/domains/ai/providers/provider-package";
import { BillingRepository } from "@repo/api/domains/billing/billing-repository";
import { runTask } from "@repo/api/domains/tasks/run-task";
import { TasksService } from "@repo/api/domains/tasks/tasks-service";
import { fakeProviderPackage } from "@repo/api/test/fake-provider-package";
import { createTestUser } from "@repo/api/test/create-test-user";
import {
  clearTestDatabase,
  closeTestDatabase,
  getTestDatabase,
} from "@repo/api/test/pglite";

import { grantCredits, spendableTotal } from "./credit-ledger";
import { creditSettings } from "./credit-pricing";
import { CreditsService } from "./credits-service";
import type { CourtesyKind } from "./schemas/credits";
import { aiKeysTable } from "../ai/db/ai-tables";
import { subscriptionsTable } from "../billing/db/billing-tables";
import { tasksTable } from "../tasks/db/tasks-tables";

vi.mock("@repo/common/env/web.env", () => ({
  env: {
    ENCRYPTION_MASTER_KEY: `v1:${randomBytes(32).toString("base64")}`,
  },
}));
vi.mock("@repo/api/tools/trigger/trigger-client", () => ({
  triggerClient: { trigger: vi.fn(), reportProgress: vi.fn() },
}));

const apiKey = "sk-ant-api03-test-key-0123456789abcdefWXYZ";
const fakeTrigger = () => ({
  trigger: vi.fn(async () => ({ runId: "run_1", accessToken: "token" })),
});

async function setup() {
  const db = await getTestDatabase();
  const user = await createTestUser("ada@example.com", { credits: 0 });
  const owner = await createTestUser("owner@example.com", { credits: 0 });
  const fake = fakeProviderPackage({});
  const keys = new AiKeysService(db, () => fake.providerPackage);
  const credits = new CreditsService(db);
  const tasks = new TasksService(db, fakeTrigger(), undefined, keys);
  const courtesy = (kind: CourtesyKind = "credits") =>
    credits.grantCourtesy({
      adminUserId: owner.id,
      email: "ada@example.com",
      kind,
      endsAt: null,
    });
  const subscribe = async (
    plan: "credits" | "own_key" = "credits",
    stripeSubscriptionId = "sub_1",
    days = 29
  ) => {
    const billing = new BillingRepository(db);
    const now = Date.now();
    await billing.upsertSubscription({
      userId: user.id,
      stripeSubscriptionId,
      plan,
      status: "active",
      interval: days > 31 ? "year" : "month",
      currentPeriodStart: new Date(now - 86_400_000),
      currentPeriodEnd: new Date(now + days * 86_400_000),
      cancelAtPeriodEnd: false,
    });
    await billing.recordPaidInvoice({
      stripeSubscriptionId,
      invoiceId: `in_${stripeSubscriptionId}`,
      periodStart: new Date(now - 86_400_000),
      periodEnd: new Date(now + days * 86_400_000),
    });
  };
  const funding = async (taskId: string) =>
    (await db.select().from(tasksTable)).find((row) => row.id === taskId)
      ?.funding;
  return { db, user, fake, keys, credits, tasks, courtesy, subscribe, funding };
}

describe("own keys and funding", () => {
  beforeEach(async () => {
    await clearTestDatabase();
  });

  afterAll(async () => {
    await closeTestDatabase();
  });

  it("keeps keys for the own-key and courtesy plans, encrypted, showing only their end", async () => {
    const ctx = await setup();
    await expect(
      ctx.keys.save({ userId: ctx.user.id, apiKey })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });

    await ctx.courtesy("own_key");
    await ctx.keys.save({ userId: ctx.user.id, apiKey });

    expect(await ctx.keys.get(ctx.user.id)).toMatchObject({
      lastCharacters: "WXYZ",
      status: "active",
    });
    const [row] = await ctx.db.select().from(aiKeysTable);
    expect(row.encryptedKey).not.toContain("sk-ant");
  });

  it("keeps one key per provider, the first one active until the user switches", async () => {
    const ctx = await setup();
    await ctx.courtesy("own_key");
    await ctx.keys.save({ userId: ctx.user.id, apiKey });
    await ctx.keys.save({
      userId: ctx.user.id,
      provider: "google",
      apiKey: "AQ.gemini-test-key-0123456789abcdefGOOG",
    });

    const keys = await ctx.keys.list(ctx.user.id);
    expect(keys.map((key) => [key.provider, key.active])).toEqual([
      ["anthropic", true],
      ["google", false],
    ]);

    await ctx.keys.activate(ctx.user.id, "google");
    expect(await ctx.keys.get(ctx.user.id)).toMatchObject({
      provider: "google",
      lastCharacters: "GOOG",
    });

    // Removing the active key hands over to the one left.
    await ctx.keys.remove(ctx.user.id, "google");
    expect(await ctx.keys.get(ctx.user.id)).toMatchObject({
      provider: "anthropic",
      active: true,
    });
  });

  it("saves a key its provider refuses the maximum level on, with that level off", async () => {
    const ctx = await setup();
    await ctx.courtesy("own_key");
    ctx.fake.validateKey.mockImplementation((role) =>
      role === "maximum"
        ? Promise.reject(new KeyUnusableError("out_of_credit", "google"))
        : Promise.resolve()
    );

    expect(
      await ctx.keys.save({
        userId: ctx.user.id,
        provider: "google",
        apiKey: "AQ.gemini-free-tier-0123456789abcdefFREE",
      })
    ).toEqual({ status: "active", maximumAvailable: false });
    expect(await ctx.keys.get(ctx.user.id)).toMatchObject({
      provider: "google",
      status: "active",
      maximumAvailable: false,
    });
  });

  it("pays for company research with credits when the active key has no research", async () => {
    const ctx = await setup();
    await ctx.courtesy("own_key");
    await grantCredits(ctx.db, {
      userId: ctx.user.id,
      source: "pack",
      amount: 300,
      origin: "pack:cs_research",
      expiresAt: null,
    });
    await ctx.keys.save({
      userId: ctx.user.id,
      provider: "google",
      apiKey: "AQ.gemini-test-key-0123456789abcdefGOOG",
    });
    const research = () =>
      ctx.tasks.start({ userId: ctx.user.id, type: "research_company" });

    // Gemini can't research: stored credits, after the user's OK.
    await expect(research()).rejects.toMatchObject({
      code: "PAYMENT_REQUIRED",
    });
    await ctx.credits.confirmStoredCredits(ctx.user.id);
    expect(await ctx.funding((await research()).task.id)).toBe("credits");

    // With an Anthropic key saved, the user's keys pay for it.
    await ctx.keys.save({ userId: ctx.user.id, apiKey });
    expect(await ctx.funding((await research()).task.id)).toBe("key");
  });

  it("refuses the maximum level on a key without its model, and offers the other key", async () => {
    const ctx = await setup();
    await ctx.courtesy("own_key");
    ctx.fake.validateKey.mockImplementation((role) =>
      role === "maximum"
        ? Promise.reject(new KeyUnusableError("out_of_credit", "google"))
        : Promise.resolve()
    );
    await ctx.keys.save({
      userId: ctx.user.id,
      provider: "google",
      apiKey: "AQ.gemini-free-tier-0123456789abcdefFREE",
    });

    await expect(
      ctx.tasks.start({
        userId: ctx.user.id,
        type: "generate_document",
        hints: { maximum: true },
      })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    const summary = await ctx.credits.summary(ctx.user.id);
    expect(summary.key).toMatchObject({
      provider: "google",
      maximumAvailable: false,
      otherKey: null,
    });

    // A working Anthropic key saved beside it is the one to finish with
    // when the active key stops.
    ctx.fake.validateKey.mockImplementation(() => Promise.resolve());
    await ctx.keys.save({ userId: ctx.user.id, apiKey });
    await new AiKeysRepository(ctx.db).setStatus(
      ctx.user.id,
      "out_of_credit",
      new Date(),
      "google"
    );
    expect((await ctx.credits.summary(ctx.user.id)).key).toMatchObject({
      status: "out_of_credit",
      otherKey: { provider: "anthropic" },
    });
  });

  it("refuses a key the provider refuses", async () => {
    const ctx = await setup();
    await ctx.courtesy("own_key");
    ctx.fake.validateKey.mockRejectedValueOnce(new KeyUnusableError("refused"));

    await expect(
      ctx.keys.save({ userId: ctx.user.id, apiKey })
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      cause: { reason: "refused" },
    });
    expect(await ctx.keys.get(ctx.user.id)).toBeNull();
  });

  it("saves a key without credit, marked, so it can wait for its renewal", async () => {
    const ctx = await setup();
    await ctx.courtesy("own_key");
    ctx.fake.validateKey.mockRejectedValueOnce(
      new KeyUnusableError("out_of_credit")
    );

    expect(await ctx.keys.save({ userId: ctx.user.id, apiKey })).toEqual({
      status: "out_of_credit",
      maximumAvailable: true,
    });
    expect((await ctx.keys.get(ctx.user.id))?.status).toBe("out_of_credit");
    expect(await ctx.keys.recheck(ctx.user.id)).toEqual({ status: "active" });
  });

  it("checks a key marked unusable again before AI runs, and uses it once it works", async () => {
    const ctx = await setup();
    await ctx.courtesy("credits");
    ctx.fake.validateKey.mockRejectedValueOnce(
      new KeyUnusableError("out_of_credit")
    );
    await ctx.keys.save({ userId: ctx.user.id, apiKey });

    const { task } = await ctx.tasks.start({
      userId: ctx.user.id,
      type: "analyze_opening",
    });

    expect(await ctx.funding(task.id)).toBe("key");
    expect((await ctx.keys.get(ctx.user.id))?.status).toBe("active");
  });

  it("keeps a key still without credit marked, and the task on credits", async () => {
    const ctx = await setup();
    await ctx.courtesy("credits");
    ctx.fake.validateKey.mockRejectedValue(
      new KeyUnusableError("out_of_credit")
    );
    await ctx.keys.save({ userId: ctx.user.id, apiKey });

    const { task } = await ctx.tasks.start({
      userId: ctx.user.id,
      type: "analyze_opening",
    });

    expect(await ctx.funding(task.id)).toBe("credits");
    expect((await ctx.keys.get(ctx.user.id))?.status).toBe("out_of_credit");
  });

  it("keeps the marked key when checking it again fails to reach the provider", async () => {
    const ctx = await setup();
    await ctx.courtesy("credits");
    ctx.fake.validateKey.mockRejectedValueOnce(
      new KeyUnusableError("out_of_credit")
    );
    await ctx.keys.save({ userId: ctx.user.id, apiKey });
    ctx.fake.validateKey.mockRejectedValueOnce(new Error("network down"));

    const { task } = await ctx.tasks.start({
      userId: ctx.user.id,
      type: "analyze_opening",
    });

    expect(await ctx.funding(task.id)).toBe("credits");
    expect((await ctx.keys.get(ctx.user.id))?.status).toBe("out_of_credit");
  });

  it("doesn't check a working key again before AI runs", async () => {
    const ctx = await setup();
    await ctx.courtesy("credits");
    await ctx.keys.save({ userId: ctx.user.id, apiKey });

    // Saving checks the key and the maximum level's model.
    expect(ctx.fake.validateKey).toHaveBeenCalledTimes(2);

    await ctx.tasks.start({ userId: ctx.user.id, type: "analyze_opening" });

    expect(ctx.fake.validateKey).toHaveBeenCalledTimes(2);
  });

  it("funds a courtesy user's tasks with their key first, reserving nothing", async () => {
    const ctx = await setup();
    await ctx.courtesy("credits");
    await ctx.keys.save({ userId: ctx.user.id, apiKey });

    const { task } = await ctx.tasks.start({
      userId: ctx.user.id,
      type: "analyze_opening",
    });

    expect(await ctx.funding(task.id)).toBe("key");
    expect(await spendableTotal(ctx.db, ctx.user.id, "any", new Date())).toBe(
      creditSettings.subscriptionMonthlyCredits
    );
  });

  it("takes no credit for what no one asked for: the user's key, else ours", async () => {
    const ctx = await setup();
    // No credits at all: still runs, on StoryToRole's key.
    const free = await ctx.tasks.start({
      userId: ctx.user.id,
      type: "sample",
    });
    expect(await ctx.funding(free.task.id)).toBe("credits");

    await ctx.courtesy("credits");
    await ctx.keys.save({ userId: ctx.user.id, apiKey });
    const keyed = await ctx.tasks.start({
      userId: ctx.user.id,
      type: "sample",
    });
    expect(await ctx.funding(keyed.task.id)).toBe("key");
    expect(await spendableTotal(ctx.db, ctx.user.id, "any", new Date())).toBe(
      creditSettings.subscriptionMonthlyCredits
    );
  });

  it("funds an own-key subscriber with their key, granting Free's fit checks only", async () => {
    const ctx = await setup();
    await ctx.subscribe("own_key");
    await ctx.keys.save({ userId: ctx.user.id, apiKey });

    const { task } = await ctx.tasks.start({
      userId: ctx.user.id,
      type: "generate_document",
    });

    expect(await ctx.funding(task.id)).toBe("key");
    expect(await spendableTotal(ctx.db, ctx.user.id, "any", new Date())).toBe(
      0
    );
    expect(
      await spendableTotal(ctx.db, ctx.user.id, "fit_check", new Date())
    ).toBe(10);
  });

  it("never funds a credit subscriber with a key left saved", async () => {
    const ctx = await setup();
    await ctx.courtesy("own_key");
    await ctx.keys.save({ userId: ctx.user.id, apiKey });
    await ctx.subscribe("credits");
    await expect(
      ctx.keys.save({ userId: ctx.user.id, apiKey })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });

    const asked = await ctx.tasks.start({
      userId: ctx.user.id,
      type: "analyze_opening",
    });
    const unasked = await ctx.tasks.start({
      userId: ctx.user.id,
      type: "sample",
    });

    expect(await ctx.funding(asked.task.id)).toBe("credits");
    expect(await ctx.funding(unasked.task.id)).toBe("credits");
    // The credit meter doesn't present it as paying either.
    expect((await ctx.credits.summary(ctx.user.id)).key).toBeNull();
  });

  it("spends what a replaced annual plan still grants before the own key", async () => {
    const ctx = await setup();
    await ctx.subscribe("credits", "sub_annual", 200);
    await new BillingRepository(ctx.db).markReplaced("sub_annual", new Date());
    await ctx.subscribe("own_key", "sub_key");
    await ctx.keys.save({ userId: ctx.user.id, apiKey });

    const largest = { positions: 20, thorough: true, maximum: true };
    const first = await ctx.tasks.start({
      userId: ctx.user.id,
      type: "generate_document",
      hints: largest,
    });
    expect(await ctx.funding(first.task.id)).toBe("credits");

    // What is left of the month's 600 can't cover it: the key pays.
    const second = await ctx.tasks.start({
      userId: ctx.user.id,
      type: "generate_document",
      hints: largest,
    });
    expect(await ctx.funding(second.task.id)).toBe("key");

    // A month later the old year still grants its 600.
    const later = new Date(Date.now() + 31 * 86_400_000);
    await ctx.credits.summary(ctx.user.id, later);
    expect(
      await spendableTotal(ctx.db, ctx.user.id, "any", later)
    ).toBeGreaterThanOrEqual(600);
  });

  it("keeps a replaced year's credits after switching back to credits", async () => {
    const ctx = await setup();
    await ctx.subscribe("credits", "sub_annual", 200);
    await new BillingRepository(ctx.db).markReplaced("sub_annual", new Date());
    // Own key first, then back to credits on the same subscription.
    await ctx.subscribe("credits", "sub_key");

    await ctx.credits.summary(ctx.user.id);
    expect(await spendableTotal(ctx.db, ctx.user.id, "any", new Date())).toBe(
      1200
    );
  });

  it("removes an own-key subscriber's key only once the plan is cancelled", async () => {
    const ctx = await setup();
    await ctx.subscribe("own_key");
    await ctx.keys.save({ userId: ctx.user.id, apiKey });
    // Replacing the key is always allowed.
    await ctx.keys.save({ userId: ctx.user.id, apiKey: `${apiKey}2` });

    await expect(ctx.keys.remove(ctx.user.id)).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    });

    const [row] = await ctx.db.select().from(subscriptionsTable);
    await new BillingRepository(ctx.db).upsertSubscription({
      ...row,
      cancelAtPeriodEnd: true,
    });
    await ctx.keys.remove(ctx.user.id);
    expect(await ctx.keys.get(ctx.user.id)).toBeNull();
  });

  it("asks before spending stored credits once the key ran out", async () => {
    const ctx = await setup();
    await ctx.courtesy("own_key");
    await grantCredits(ctx.db, {
      userId: ctx.user.id,
      source: "pack",
      amount: 300,
      origin: "pack:cs_1",
      expiresAt: null,
    });
    // Not a fit check: the own-key courtesy's Free fit checks don't pay.
    await ctx.keys.save({ userId: ctx.user.id, apiKey });
    await new AiKeysRepository(ctx.db).setStatus(
      ctx.user.id,
      "out_of_credit",
      new Date()
    );
    // Still without credit when checked again.
    ctx.fake.validateKey.mockRejectedValue(
      new KeyUnusableError("out_of_credit")
    );

    await expect(
      ctx.tasks.start({ userId: ctx.user.id, type: "split_instructions" })
    ).rejects.toMatchObject({
      code: "PAYMENT_REQUIRED",
      cause: { needed: 3, available: 0, stored: 300 },
    });

    await ctx.credits.confirmStoredCredits(ctx.user.id);
    const { task } = await ctx.tasks.start({
      userId: ctx.user.id,
      type: "split_instructions",
    });
    expect(await ctx.funding(task.id)).toBe("credits");

    // The confirmation covered that task: the next one asks again.
    await expect(
      ctx.tasks.start({ userId: ctx.user.id, type: "split_instructions" })
    ).rejects.toMatchObject({ code: "PAYMENT_REQUIRED" });
  });

  it("stops a key-funded task whose key runs out, charging nothing", async () => {
    const ctx = await setup();
    await ctx.courtesy("credits");
    await ctx.keys.save({ userId: ctx.user.id, apiKey });
    const { task } = await ctx.tasks.start({
      userId: ctx.user.id,
      type: "analyze_opening",
    });

    await expect(
      runTask({ db: ctx.db, taskId: task.id, type: "analyze_opening" }, () =>
        Promise.reject(new KeyUnusableError("out_of_credit"))
      )
    ).rejects.toBeInstanceOf(KeyUnusableError);

    expect((await ctx.keys.get(ctx.user.id))?.status).toBe("out_of_credit");
    const [row] = await ctx.db.select().from(tasksTable);
    expect(row.errorMessage).toBe("key_out_of_credit");
    expect(await spendableTotal(ctx.db, ctx.user.id, "any", new Date())).toBe(
      creditSettings.subscriptionMonthlyCredits
    );
    const summary = await ctx.credits.summary(ctx.user.id);
    expect(summary.key).toMatchObject({
      status: "out_of_credit",
      paysNext: false,
      stoppedTaskEstimate: 3,
    });
  });
});
