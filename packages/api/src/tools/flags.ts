import { auth } from "@clerk/nextjs/server";
import { vercelAdapter } from "@flags-sdk/vercel";
import { dedupe, flag } from "flags/next";

/** Who a flag is evaluated for: Vercel Flags targets by the Clerk user ID. */
type FlagEntities = { user?: { id: string } };

const identify = dedupe(async (): Promise<FlagEntities> => {
  const { userId } = await auth();
  return userId ? { user: { id: userId } } : {};
});

/**
 * The cover letter, with the motivation interview and company research
 * that feed it (issue #174). Off for everyone in production until the
 * research is reworked, on for those its rules on Vercel Flags name. It
 * falls back to off when Vercel Flags can't answer.
 */
export const coverLetterFlag = flag<boolean, FlagEntities>({
  key: "cover-letter",
  description:
    "The cover letter, its motivation interview and company research",
  adapter: vercelAdapter(),
  identify,
  defaultValue: false,
});
