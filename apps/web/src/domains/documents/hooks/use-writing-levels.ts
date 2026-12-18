"use client";

import type { WritingLevel } from "@repo/api/domains/documents/schemas/document";

import { useCredits } from "~/domains/credits/hooks/use-credits";

/**
 * The writing levels to offer: the maximum one only when the key that
 * pays can run its model (ADR 0015: a Gemini free-tier key has no
 * Carbon). Credits and other keys offer both.
 */
export function useWritingLevels(): WritingLevel[] {
  const credits = useCredits();
  const key = credits.data?.key;
  return key?.paysNext && !key.maximumAvailable
    ? ["standard"]
    : ["standard", "maximum"];
}
