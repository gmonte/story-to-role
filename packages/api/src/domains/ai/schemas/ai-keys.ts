import { z } from "zod";

import { aiProviders } from "../providers/providers";

export const aiProviderSchema = z.enum(aiProviders);

export const aiKeyStatusSchema = z.enum(["active", "out_of_credit", "refused"]);
export type AiKeyStatus = z.infer<typeof aiKeyStatusSchema>;

/** A user's key as the interface shows it: never the key itself. */
export const aiKeyViewSchema = z.object({
  provider: aiProviderSchema,
  // The key format's public prefix and the key's last characters.
  keyPrefix: z.string(),
  lastCharacters: z.string(),
  status: aiKeyStatusSchema,
  statusChangedAt: z.date().nullable(),
  createdAt: z.date(),
  // The one the user's key-funded calls run on.
  active: z.boolean(),
  // False when the provider refused the maximum level's model on this key.
  maximumAvailable: z.boolean(),
});
export type AiKeyView = z.infer<typeof aiKeyViewSchema>;
