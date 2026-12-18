import { randomUUID } from "node:crypto";

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { appRouter } from "@repo/api/router";
import { createTestUser } from "@repo/api/test/create-test-user";
import { clearTestDatabase, closeTestDatabase } from "@repo/api/test/pglite";
import { coverLetterFlag } from "@repo/api/tools/flags";
import type * as RateLimit from "@repo/api/tools/rate-limit";
import { createCallerFactory } from "@repo/api/tools/trpc";

vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn() }));
// The router imports the database before this file's imports run.
vi.mock("@repo/api/tools/db", async () => ({
  db: await (await import("@repo/api/test/pglite")).getTestDatabase(),
}));
vi.mock("@repo/common/env/web.env", async () => ({
  env: {
    ENCRYPTION_MASTER_KEY: `v1:${(await import("node:crypto")).randomBytes(32).toString("base64")}`,
  },
}));
vi.mock("@repo/api/tools/flags", () => ({ coverLetterFlag: vi.fn() }));
vi.mock("@repo/api/tools/rate-limit", async (original) => ({
  ...(await original<typeof RateLimit>()),
  upstashRateLimiter: { allow: async () => true },
}));

function callerFor(clerkUserId: string) {
  // Message ids come from the formatjs babel plugin, which tests don't run.
  const t = {
    formatMessage: ({ defaultMessage }: { defaultMessage: string }) =>
      defaultMessage,
  };
  return createCallerFactory(appRouter)({
    session: { userId: clerkUserId },
    t,
    headers: new Headers(),
  } as never);
}

type Caller = ReturnType<typeof callerFor>;

beforeEach(async () => {
  await clearTestDatabase();
  await createTestUser("ada@example.com");
});
afterAll(closeTestDatabase);

// Every call is about an opening that doesn't exist: with the flag on it
// reaches the service (NOT_FOUND), with it off it never gets there.
const openingId = randomUUID();
const versionId = randomUUID();
const calls = {
  "research.start": (caller: Caller) => caller.research.start({ openingId }),
  "research.selectFacts": (caller: Caller) =>
    caller.research.selectFacts({ openingId, companyFactIds: [] }),
  "motivation.start": (caller: Caller) =>
    caller.motivation.start({ openingId }),
  "motivation.skip": (caller: Caller) => caller.motivation.skip({ openingId }),
  "letters.generate": (caller: Caller) =>
    caller.letters.generate({
      openingId,
      language: "en-US",
      tone: "formal",
      writingLevel: "standard",
      resumeVersionId: null,
    }),
  "letters.update": (caller: Caller) => caller.letters.update({ versionId }),
};

describe("the cover-letter flag", () => {
  it.each(Object.entries(calls))(
    "refuses %s while it is off for the caller",
    async (_name, call) => {
      vi.mocked(coverLetterFlag).mockResolvedValue(false);

      await expect(
        call(callerFor("clerk_ada@example.com"))
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  );

  it.each(Object.entries(calls))(
    "lets %s through while it is on",
    async (_name, call) => {
      vi.mocked(coverLetterFlag).mockResolvedValue(true);

      await expect(
        call(callerFor("clerk_ada@example.com"))
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
  );
});
