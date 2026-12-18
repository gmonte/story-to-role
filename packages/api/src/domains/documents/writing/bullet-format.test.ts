import { describe, expect, it } from "vitest";

import {
  adjusterPrompt,
  editorPrompt,
  reviewerPrompt,
  strategistPrompt,
} from "../generation/resume-prompts";
import { linkedinPrompt } from "../linkedin/linkedin-prompts";
import { defaultGenerationSettings } from "../schemas/generation-settings";
import {
  bulletFormatRule,
  checkBulletShape,
  unsupportedClaims,
} from "./bullet-format";

describe("checkBulletShape", () => {
  it("accepts well-shaped bullets in both languages", () => {
    expect(
      checkBulletShape(
        "Redesigned the billing service, cutting processing time by half, using Node.js and Postgres.",
        "en-US"
      )
    ).toEqual([]);
    expect(
      checkBulletShape(
        "Implementei a fila de notificações, reduzindo os atrasos, com Node.js e AWS SQS.",
        "pt-BR"
      )
    ).toEqual([]);
  });

  it("accepts the bullet format's examples", () => {
    const examples = [
      "Reduced average processing time from 15 minutes to 3 minutes by redesigning the processing architecture using Node.js, TypeScript, and AWS.",
      "Replaced paper-based sales forms with a mobile application that allowed salespeople to complete transactions directly in the app, using React Native and native integrations.",
      "Consolidated five React and React Native applications into a shared monorepo, standardizing dependencies, tooling, and shared packages with PNPM Workspaces.",
      "Built a reporting engine enabling customizable dashboards to be exported as PDFs or delivered through emails, on demand or on a schedule, using React Email, Playwright, and SVG charts.",
    ];
    for (const example of examples)
      expect(checkBulletShape(example, "en-US")).toEqual([]);
  });

  it("flags a bare list of technologies", () => {
    expect(
      checkBulletShape("React, Node.js, Postgres, AWS", "en-US")
    ).toContain("techList");
    expect(
      checkBulletShape("Tecnologias: React, Node.js, AWS", "pt-BR")
    ).toContain("techList");
  });

  it("flags a bullet over three lines", () => {
    expect(
      checkBulletShape(`Built ${"a very long thing ".repeat(25)}.`, "en-US")
    ).toContain("tooLong");
  });

  it("flags openings that aren't an action", () => {
    expect(
      checkBulletShape("Responsible for the billing service.", "en-US")
    ).toContain("opening");
    expect(
      checkBulletShape("Responsável por manter o serviço de cobrança.", "pt-BR")
    ).toContain("opening");
    expect(checkBulletShape("Development of the API.", "en-US")).toContain(
      "opening"
    );
    expect(
      checkBulletShape("Desenvolvimento da API de cobrança.", "pt-BR")
    ).toContain("opening");
    expect(checkBulletShape("I built the billing API.", "en-US")).toContain(
      "opening"
    );
    expect(
      checkBulletShape("Eu construí a API de cobrança.", "pt-BR")
    ).toContain("opening");
  });

  it("flags a benefit the lines it rests on don't name", () => {
    expect(
      checkBulletShape(
        "Migrated the CI to GitHub Actions, increasing team productivity.",
        "en-US",
        ["Migrated the CI to GitHub Actions."]
      )
    ).toEqual(["unsupportedClaim"]);
    expect(
      unsupportedClaims(
        "Moved the jobs to Cloud Functions, resulting in cloud cost reductions and improved operational efficiency.",
        "en-US",
        ["Moved the jobs to Cloud Functions."]
      )
    ).toEqual(["improved operational efficiency", "cost reductions"]);
    expect(
      unsupportedClaims(
        "Criei testes de integração, reduzindo os bugs em produção, com Jest.",
        "pt-BR",
        []
      )
    ).toEqual(["reduzindo os bugs"]);
  });

  it("accepts a benefit the lines it rests on name", () => {
    expect(
      checkBulletShape(
        "Moved the jobs to Cloud Functions, cutting cloud costs by 20%.",
        "en-US",
        ["Moved the jobs to Cloud Functions; cloud costs fell 20% [measured]."]
      )
    ).toEqual([]);
  });
});

describe("prompts", () => {
  const settings = defaultGenerationSettings;
  const resume = { kind: "resume", header: {}, sections: [] } as never;
  it("carry the bullet format", () => {
    const prompts = [
      strategistPrompt("m", settings),
      reviewerPrompt({
        material: "m",
        resume: "r",
        pages: 1,
        maxPages: 2,
        feedbackLanguage: "English",
      }),
      editorPrompt({
        material: "m",
        settings,
        draft: {} as never,
        advice: [],
        inconsistencies: [],
        dropped: [],
        forbiddenLines: [],
        pages: 1,
      }),
      adjusterPrompt({ material: "m", settings, reference: resume }),
      linkedinPrompt("m", []),
    ];
    for (const prompt of prompts) {
      expect(prompt.system).toContain(bulletFormatRule);
    }
  });

  it("put the shared material first, the same for every call, for the cache", () => {
    const prompts = [
      strategistPrompt("material", settings),
      reviewerPrompt({
        material: "material",
        resume: "r",
        pages: 1,
        maxPages: 2,
        feedbackLanguage: "English",
      }),
      adjusterPrompt({ material: "material", settings, reference: resume }),
      linkedinPrompt("material", []),
    ];
    for (const prompt of prompts) {
      expect(prompt.context).toBe("material");
      expect(prompt.system).not.toContain("material\n");
    }
  });
});
