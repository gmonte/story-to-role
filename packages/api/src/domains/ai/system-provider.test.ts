import { randomBytes } from "node:crypto";

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { getUserCipher } from "@repo/api/domains/encryption/user-cipher";
import { createTestUser } from "@repo/api/test/create-test-user";
import {
  clearTestDatabase,
  closeTestDatabase,
  getTestDatabase,
} from "@repo/api/test/pglite";

import { resolveAiFunding } from "./ai-funding";
import { AiSettingsService } from "./ai-settings-service";
import { systemProvider } from "./system-provider";

type TestEnv = {
  ENCRYPTION_MASTER_KEY: string;
  ANTHROPIC_API_KEY: string;
  GEMINI_API_KEY?: string;
};
const env = vi.hoisted((): TestEnv => ({
  ENCRYPTION_MASTER_KEY: "",
  ANTHROPIC_API_KEY: "test-anthropic-key",
  GEMINI_API_KEY: "test-gemini-key",
}));
vi.mock("@repo/common/env/web.env", () => ({ env }));
env.ENCRYPTION_MASTER_KEY = `v1:${randomBytes(32).toString("base64")}`;

describe("the provider StoryToRole's key runs on", () => {
  beforeEach(async () => {
    await clearTestDatabase();
    env.GEMINI_API_KEY = "test-gemini-key";
  });

  afterAll(async () => {
    await closeTestDatabase();
  });

  it("follows the admin's default, and a user's assigned provider over it", async () => {
    const db = await getTestDatabase();
    const admin = await createTestUser("owner@example.com");
    const ada = await createTestUser("ada@example.com");
    const bob = await createTestUser("bob@example.com");
    const settings = new AiSettingsService(db);

    expect(await systemProvider(db, ada.id)).toBe("anthropic");

    await settings.setDefault({ adminUserId: admin.id, provider: "google" });
    await settings.assign({
      adminUserId: admin.id,
      email: "ADA@example.com",
      provider: "anthropic",
    });

    const funding = async (userId: string) =>
      (
        await resolveAiFunding({
          db,
          userId,
          cipher: await getUserCipher(db, userId),
          funding: "credits",
        })
      ).providerPackage.provider;
    expect(await funding(ada.id)).toBe("anthropic");
    expect(await funding(bob.id)).toBe("google");

    await settings.unassign(ada.id);
    expect(await funding(ada.id)).toBe("google");
    expect((await settings.get()).assignments).toEqual([]);
  });

  it("offers only providers with a key here, and falls back to Anthropic without one", async () => {
    const db = await getTestDatabase();
    const admin = await createTestUser("owner@example.com");
    const ada = await createTestUser("ada@example.com");
    const settings = new AiSettingsService(db);
    await settings.setDefault({ adminUserId: admin.id, provider: "google" });

    env.GEMINI_API_KEY = undefined;
    expect((await settings.get()).available).toEqual(["anthropic"]);
    await expect(
      settings.setDefault({ adminUserId: admin.id, provider: "google" })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(await systemProvider(db, ada.id)).toBe("anthropic");
  });
});
