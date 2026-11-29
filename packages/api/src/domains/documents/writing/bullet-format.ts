import type { OutputLanguage } from "../schemas/document";

/**
 * The product's universal bullet format: the same for every user, never
 * shown in the interface, edited only here. Every resume bullet (an
 * experience's or a project's) and every LinkedIn experience or project
 * bullet follows it; the cover letter (prose) and the profile (the raw
 * truth) do not. The text is in English because it goes into prompts: the
 * model writes in the document's output language.
 */
export const bulletFormatRule = [
  "Bullet format (every experience and project bullet):",
  "- Every bullet is one or two sentences, ideally fitting two to three lines of a PDF (roughly 400 characters).",
  "- Follow this structure whenever possible: Action → Impact/Result → How/With what. The elements may flow naturally in one sentence or two, and the order may be adjusted for readability.",
  "- Action: a strong past-tense verb, first person implicit. Never use “I” or “Responsible for”. Accurately distinguish individual ownership from collaborative contributions.",
  "- Impact/Result: the most concrete outcome the profile supports. Use this evidence hierarchy:",
  "  1. Measured impact: quantified results explicitly marked as measured.",
  "  2. Observed outcome: qualitative results explicitly documented.",
  "  3. Technical transformation: concrete changes to systems, architecture, processes or infrastructure.",
  "  4. Capability enabled: what the delivered work made possible, when downstream impact is unknown.",
  "  5. Scope: scale of the work, such as applications, projects, teams or components, when supported.",
  "- When downstream impact is unknown, describe what the work enabled, changed, established or delivered. Never invent or infer adoption, business impact, productivity, cost savings, performance, reliability, user satisfaction or causal outcomes.",
  "- Numbers must be explicitly supported by the profile. Never invent or extrapolate them, nor present estimates as measured.",
  "- How/With what: the relevant methods, architecture, practices and technologies the profile explicitly states. Prioritize keywords from the target opening when factually accurate. Avoid unnecessary technology lists.",
  "- Every bullet communicates a meaningful contribution and its value, not merely responsibilities or technologies.",
  "- Prefer concrete descriptions over vague claims such as “improved efficiency”, “enhanced scalability”, “increased productivity” or “optimized performance”, unless the profile supports them.",
  "- Tailor bullets to the opening by emphasizing relevant experience, never by changing or exaggerating facts.",
  "- Preserve factual accuracy over maximizing perceived impact. Every claim must be defensible in an interview.",
  "Examples, which demonstrate the structure only: never copy their facts, numbers or technologies into another profile.",
  "- Measured impact: “Reduced average processing time from 15 minutes to 3 minutes by redesigning the processing architecture using Node.js, TypeScript, and AWS.” Use quantified outcomes only when explicitly supported.",
  "- Observed outcome: “Replaced paper-based sales forms with a mobile application that allowed salespeople to complete transactions directly in the app, using React Native and native integrations.” Describe only documented outcomes.",
  "- Technical transformation: “Consolidated five React and React Native applications into a shared monorepo, standardizing dependencies, tooling, and shared packages with PNPM Workspaces.” Do not infer productivity gains.",
  "- Capability enabled / impact unknown: “Built a reporting engine enabling customizable dashboards to be exported as PDFs or delivered through emails, on demand or on a schedule, using React Email, Playwright, and SVG charts.” Describe the capability, not assumed adoption or business benefits.",
  "Avoid unsupported claims: do not write “increased productivity”, “reduced costs”, “improved scalability”, “increased adoption” or “reduced bugs” unless the profile explicitly supports them. Instead, describe the concrete change, capability, scope, automation, architecture or documented outcome.",
  "Final check: Is the action accurate? Is the outcome supported? Are numbers properly qualified? Are ownership and collaboration represented accurately? Are the technologies supported? Does the bullet demonstrate value without inventing downstream impact?",
].join("\n");

/** A bullet's shape problems code can tell (a warning, never a block). */
export type BulletShapeProblem = "techList" | "tooLong" | "opening";

/** About three lines of a PDF. */
export const bulletMaxLength = 400;

const nonVerbOpeners: Record<OutputLanguage, string[]> = {
  "en-US": [
    "responsible",
    "responsibility",
    "responsibilities",
    "the",
    "a",
    "an",
    "my",
    "our",
    "various",
    "several",
    "many",
    "experience",
    "work",
    "worked",
    "knowledge",
    "ownership",
    "duties",
    "in",
    "on",
    "with",
    "for",
    "as",
  ],
  "pt-BR": [
    "responsável",
    "responsavel",
    "responsabilidade",
    "responsabilidades",
    "o",
    "a",
    "os",
    "as",
    "um",
    "uma",
    "meu",
    "minha",
    "diversos",
    "diversas",
    "vários",
    "várias",
    "experiência",
    "experiencia",
    "trabalho",
    "conhecimento",
    "atuação",
    "atuacao",
    "em",
    "no",
    "na",
    "com",
    "para",
    "como",
  ],
};

const nounSuffixes: Record<OutputLanguage, RegExp> = {
  "en-US": /(tion|sion|ment|ness|ity|ship)s?$/,
  "pt-BR": /(ção|ções|mento|mentos|dade|dades|agem|agens)$/,
};

const firstWord = (text: string) =>
  text
    .trim()
    .replace(/^[^\p{L}]+/u, "")
    .split(/[\s,;:]+/)[0]
    ?.toLowerCase() ?? "";

/**
 * What code can tell of a bullet's shape, leniently: it is not a bare list
 * of technologies, it fits about three PDF lines, and it opens with a verb
 * rather than “Responsible for” or a noun phrase. An empty result means no
 * problem found, not that the bullet follows the format.
 */
export function checkBulletShape(
  text: string,
  language: OutputLanguage
): BulletShapeProblem[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const problems: BulletShapeProblem[] = [];

  const words = trimmed.split(/\s+/);
  const items = trimmed
    .replace(/^[^:]{0,30}:\s*/, "")
    .replace(/\.$/, "")
    .split(/\s*(?:,|;|\/|\|)\s*/);
  if (
    items.length >= 3 &&
    words.length <= 16 &&
    items.every((item) => item.split(/\s+/).length <= 3) &&
    !/[.!?]\s/.test(trimmed)
  ) {
    problems.push("techList");
  }

  if (trimmed.length > bulletMaxLength) problems.push("tooLong");

  const first = firstWord(trimmed);
  if (
    first &&
    (nonVerbOpeners[language].includes(first) ||
      nounSuffixes[language].test(first))
  ) {
    problems.push("opening");
  }
  return problems;
}
