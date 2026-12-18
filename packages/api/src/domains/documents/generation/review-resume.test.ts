import { describe, expect, it } from "vitest";

import type { AiClient } from "@repo/api/domains/ai/ai-client";
import { fakeUsage } from "@repo/api/test/fake-provider-package";

import type { ResumeContent } from "../schemas/resume-content";
import { judgeResume } from "./review-resume";

const content: ResumeContent = {
  kind: "resume",
  header: { name: "Ana", titleLine: "", contacts: [], city: "" },
  sections: [
    {
      kind: "experience",
      entries: [
        {
          positionId: "00000000-0000-4000-8000-000000000001",
          employer: "Globex",
          title: "Tech Lead",
          startDate: "2021-03",
          endDate: null,
          context: null,
          lines: [
            {
              id: "b1",
              text: "Built the reporting engine using React Email and Playwright.",
              origin: { kind: "manual" },
            },
          ],
        },
      ],
    },
  ],
};

const judge = (bulletFormat: unknown[]) =>
  judgeResume({
    ai: {
      generateObject: async () => ({
        object: {
          coverage: [],
          inconsistencies: [],
          bulletFormat,
          advice: ["Lead with the reporting engine."],
        },
        usage: fakeUsage(),
      }),
    } as unknown as AiClient,
    material: "",
    content,
    pages: 1,
    maxPages: 2,
    feedbackLanguage: "en-US",
  });

describe("judging a resume", () => {
  it("counts the bullets off the format it can quote, and gives their fixes as advice", async () => {
    const { judged } = await judge([
      {
        quote: "Built the reporting engine using React Email and Playwright.",
        missing: ["result"],
        fix: "Say what the engine enabled: dashboards sent as PDFs or emails.",
      },
      // Not in the resume: no proof.
      { quote: "Led the team.", missing: ["result"], fix: "x" },
      // Nothing missing: not a finding.
      {
        quote: "Built the reporting engine using React Email and Playwright.",
        missing: [],
        fix: "y",
      },
    ]);
    expect(judged.bulletFormat).toHaveLength(1);
    expect(judged.advice).toEqual([
      "Lead with the reporting engine.",
      "Say what the engine enabled: dashboards sent as PDFs or emails. (“Built the reporting engine using React Email and Playwright.”)",
    ]);
  });
});
