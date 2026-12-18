import { z } from "zod";

import { aiProviderSchema } from "./ai-keys";

/** The admin's view of the AI providers (ADR 0015). */
export const aiProviderSettingsSchema = z.object({
  defaultProvider: aiProviderSchema,
  // The providers StoryToRole has its own key for here: the only ones the
  // admin may choose.
  available: z.array(aiProviderSchema),
  assignments: z.array(
    z.object({
      userId: z.uuid(),
      provider: aiProviderSchema,
      email: z.string(),
      fullName: z.string(),
      createdAt: z.date(),
    })
  ),
});
export type AiProviderSettings = z.infer<typeof aiProviderSettingsSchema>;
