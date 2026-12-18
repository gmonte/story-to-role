"use client";

import { createContext, type ReactNode, useContext } from "react";

/**
 * The Vercel flags the interface reads, evaluated once on the server by
 * the workspace layout for the signed-in user. The API checks the same
 * flags itself, so hiding is never the only guard.
 */
export type Features = {
  /** The cover letter, its motivation interview and company research. */
  coverLetter: boolean;
};

const FeaturesContext = createContext<Features>({ coverLetter: false });

export function FeaturesProvider({
  features,
  children,
}: {
  features: Features;
  children: ReactNode;
}) {
  return <FeaturesContext value={features}>{children}</FeaturesContext>;
}

export function useFeatures() {
  return useContext(FeaturesContext);
}
