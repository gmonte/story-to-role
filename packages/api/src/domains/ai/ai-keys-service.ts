import { TRPCError } from "@trpc/server";

import {
  currentPlan,
  planUsesKey,
} from "@repo/api/domains/credits/credit-plan";
import { getUserCipher } from "@repo/api/domains/encryption/user-cipher";
import type { DbClient } from "@repo/api/tools/db-client";

import { AiKeysRepository } from "./ai-keys-repository";
import {
  KeyUnusableError,
  type ProviderPackage,
} from "./providers/provider-package";
import { providerDefinition, type AiProvider } from "./providers/providers";
import type { AiKeyStatus, AiKeyView } from "./schemas/ai-keys";

type PackageFactory = (input: {
  provider: AiProvider;
  apiKey: string;
}) => ProviderPackage;

const createPackage: PackageFactory = ({ provider, apiKey }) =>
  providerDefinition(provider).createPackage({ apiKey });

type KeyRow = NonNullable<Awaited<ReturnType<AiKeysRepository["findActive"]>>>;

/**
 * The key format's public prefix: up to the last `-` or `.` in its first
 * eight characters (`sk-ant-`, `AQ.`), else its first four (`AIza`).
 * Every key of that format starts the same way, so it reveals nothing.
 */
export function keyPrefix(apiKey: string) {
  const head = apiKey.slice(0, 8);
  const cut = Math.max(head.lastIndexOf("-"), head.lastIndexOf("."));
  return cut > 0 ? head.slice(0, cut + 1) : apiKey.slice(0, 4);
}

const toView = (row: KeyRow): AiKeyView => ({
  provider: row.provider,
  keyPrefix: row.keyPrefix ?? (row.provider === "anthropic" ? "sk-ant-" : ""),
  lastCharacters: row.lastCharacters,
  status: row.status,
  statusChangedAt: row.statusChangedAt,
  createdAt: row.createdAt,
  active: row.active,
  maximumAvailable: row.maximumAvailable,
});

/**
 * The user's own provider keys (ai-platform spec, "Bring your own key";
 * billing spec: they belong to the own-key subscription and the courtesy
 * plan): one per provider, one of them active (ADR 0015). Saved only once
 * a minimal call proves it works, never shown again but for its last
 * characters, decrypted in memory only for a call, deleted on removal.
 */
export class AiKeysService {
  constructor(
    private readonly db: DbClient,
    private readonly makePackage: PackageFactory = createPackage
  ) {}

  /** The active key: the one the user's key-funded calls run on. */
  async get(userId: string): Promise<AiKeyView | null> {
    const row = await new AiKeysRepository(this.db).findActive(userId);
    return row && toView(row);
  }

  /** Every key of the user, the oldest first. */
  async list(userId: string): Promise<AiKeyView[]> {
    const rows = await new AiKeysRepository(this.db).listByUserId(userId);
    return rows.map(toView);
  }

  async save(input: { userId: string; provider?: AiProvider; apiKey: string }) {
    const { kind } = await currentPlan(this.db, input.userId, new Date());
    if (!planUsesKey(kind)) {
      throw new TRPCError({ code: "PRECONDITION_FAILED" });
    }
    return this.store(input);
  }

  /**
   * Checks and keeps a key whatever the plan: `save` on a plan that uses
   * one, or the own-key subscription's Checkout, which needs a working key
   * before it opens.
   */
  async store(input: {
    userId: string;
    provider?: AiProvider;
    apiKey: string;
  }) {
    const provider = input.provider ?? "anthropic";
    const apiKey = input.apiKey.trim();
    // A refused key isn't saved; one without credit is (a Claude Max or
    // Team key waiting for its monthly credits), marked as such.
    const status = await this.check(provider, apiKey);
    if (status === "refused") throw keyRefused(new KeyUnusableError(status));
    const maximumAvailable =
      status === "active"
        ? await this.maximumAvailable(provider, apiKey)
        : true;
    const cipher = await getUserCipher(this.db, input.userId);
    await new AiKeysRepository(this.db).upsert({
      userId: input.userId,
      provider,
      encryptedKey: cipher.encrypt(apiKey),
      lastCharacters: apiKey.slice(-4),
      keyPrefix: keyPrefix(apiKey),
      status,
      maximumAvailable,
      now: new Date(),
    });
    return { status, maximumAvailable };
  }

  /** Makes the provider's saved key the active one. */
  async activate(userId: string, provider: AiProvider) {
    const repository = new AiKeysRepository(this.db);
    if (!(await repository.findByProvider(userId, provider))) {
      throw new TRPCError({ code: "NOT_FOUND" });
    }
    await repository.setActive(userId, provider);
  }

  /** Checks a saved key again (its credit renewed, say) and records it. */
  async recheck(userId: string, provider?: AiProvider) {
    const repository = new AiKeysRepository(this.db);
    const row = provider
      ? await repository.findByProvider(userId, provider)
      : await repository.findActive(userId);
    if (!row) throw new TRPCError({ code: "NOT_FOUND" });
    return this.recheckRow(row);
  }

  /**
   * Before AI runs: an active key marked unusable is checked again, so
   * credit added since puts it back to work without the user asking. A
   * working key isn't checked, and a check that can't reach the provider
   * leaves the mark as it was.
   */
  async recheckIfUnusable(userId: string) {
    const row = await new AiKeysRepository(this.db).findActive(userId);
    if (!row || row.status === "active") return;
    const { kind } = await currentPlan(this.db, userId, new Date());
    if (!planUsesKey(kind)) return;
    await this.recheckRow(row).catch(() => undefined);
  }

  private async recheckRow(row: KeyRow) {
    const { userId } = row;
    const repository = new AiKeysRepository(this.db);
    const cipher = await getUserCipher(this.db, userId);
    const status = await this.check(
      row.provider,
      cipher.decrypt(row.encryptedKey)
    );
    await repository.setStatus(userId, status, new Date(), row.provider);
    return { status };
  }

  /**
   * Billing spec: an own-key subscriber removes a key while another stays
   * saved, and the last one only once the subscription is cancelled.
   */
  async remove(userId: string, provider: AiProvider = "anthropic") {
    const repository = new AiKeysRepository(this.db);
    const keys = await repository.listByUserId(userId);
    if (keys.length <= 1) {
      const { subscription } = await currentPlan(this.db, userId, new Date());
      if (subscription?.plan === "own_key" && !subscription.cancelAtPeriodEnd) {
        throw new TRPCError({ code: "PRECONDITION_FAILED" });
      }
    }
    await repository.delete(userId, provider);
  }

  /** What the provider says of the key: works, out of credit, refused. */
  private async check(
    provider: AiProvider,
    apiKey: string
  ): Promise<AiKeyStatus> {
    try {
      await this.makePackage({ provider, apiKey }).validateKey();
      return "active";
    } catch (error) {
      if (error instanceof KeyUnusableError) return error.reason;
      throw error;
    }
  }

  /**
   * Whether the key may run the maximum level's model (a Gemini free-tier
   * key has no Carbon). A check that can't reach the provider counts as
   * yes: the level then fails on its own, with the usual error.
   */
  private async maximumAvailable(provider: AiProvider, apiKey: string) {
    try {
      await this.makePackage({ provider, apiKey }).validateKey("maximum");
      return true;
    } catch (error) {
      return !(error instanceof KeyUnusableError);
    }
  }
}

/** The interface reads the reason from the error's data (tools/trpc). */
const keyRefused = (error: KeyUnusableError) =>
  new TRPCError({ code: "BAD_REQUEST", message: error.message, cause: error });
