import { parsePublicNames, publicNameValues } from "../rules/public-names";
import { parseTranslations, translationValues } from "../rules/translations";
import type { ProfileBlock } from "./blocks";
import { canonicalMonth, readMonth } from "./dates";
import { canonicalMarkText, findMarks, hasFigure } from "./marks";
import {
  competencyLevelOf,
  isConceptLevel,
  normalizeLabel,
  profileSectionKeys,
  type CompetencyLevel,
} from "./sections";
import {
  readLooseProjectTitle,
  readLooseTitle,
  readStructure,
  sectionOf,
  splitLabel,
  type ProfileStructure,
} from "./structure";

/**
 * Format findings break what the rest of the product reads and block
 * publishing; content findings point at what the method asks for and never
 * block (profile spec, "The linter").
 */
export type FindingKind = "format" | "content";

export const findingCodes = {
  missingSection: "format",
  sectionOrder: "format",
  // A second heading of a section the document already has.
  duplicateSection: "format",
  experienceTitle: "format",
  // A project's heading not in `### Name (YYYY-MM to YYYY-MM)`.
  projectTitle: "format",
  dateFormat: "format",
  educationFormat: "format",
  certificationFormat: "format",
  certificationStatus: "format",
  competencyLevel: "format",
  // A note written among a level's names (“na Contrary”, “sei o que
  // são”): it is lost, and the names after it read as that level's.
  competencyNote: "format",
  unmarkedFigure: "content",
  markFormat: "content",
  missingNotDone: "content",
  experienceOrder: "content",
  experienceOverlap: "content",
  expiredWithoutDate: "content",
  competencyMissing: "content",
  competencyUnbacked: "content",
  studiedUsed: "content",
  // An entry of the public names line missing its original or its public form.
  publicNameFormat: "content",
  // An entry of a translations line missing its original or its translation.
  translationFormat: "content",
  // An item under Addenda, which is no longer read.
  addendumToPlace: "content",
  // The job preferences document's own.
  workModelUnknown: "content",
} as const satisfies Record<string, FindingKind>;

export type FindingCode = keyof typeof findingCodes;

export type ProfileFinding = {
  code: FindingCode;
  kind: FindingKind;
  // The block the finding is on, and the characters of its text it covers;
  // null for the document as a whole (a missing section).
  line: number | null;
  from: number;
  to: number;
  fixable: boolean;
  params?: Record<string, string>;
};

const fixableCodes = new Set<FindingCode>([
  "missingSection",
  "sectionOrder",
  "duplicateSection",
  "dateFormat",
  "certificationStatus",
  "markFormat",
]);

function finding(
  code: FindingCode,
  line: number | null,
  range: { from: number; to: number },
  extra: { fixable?: boolean; params?: Record<string, string> } = {}
): ProfileFinding {
  return {
    code,
    kind: findingCodes[code],
    line,
    from: range.from,
    to: range.to,
    fixable: extra.fixable ?? fixableCodes.has(code),
    ...(extra.params ? { params: extra.params } : {}),
  };
}

function whole(block: ProfileBlock) {
  return { from: 0, to: block.text.length };
}

// A tool or competency is a short name; a longer phrase, or one opening with
// a connecting word, is prose around it.
const maxNameWords = 5;
const proseStarts = new Set([
  "a",
  "o",
  "as",
  "os",
  "com",
  "sem",
  "para",
  "por",
  "pelo",
  "pela",
  "no",
  "na",
  "nos",
  "nas",
  "em",
  "de",
  "do",
  "da",
  "ele",
  "ela",
  "alguns",
  "algumas",
  "um",
  "uma",
  "the",
  "with",
  "without",
  "for",
  "by",
  "in",
  "on",
  "of",
  "some",
  "an",
  // Notes about how a name is known, never a name: “sei o que são”,
  // “quando usar”, “only in side projects”.
  "quando",
  "sei",
  "que",
  "como",
  "onde",
  "mas",
  "só",
  "apenas",
  "when",
  "how",
  "only",
  "but",
]);

/**
 * Splits a list of names ("Python, SQL e Docker", "Web: Next.js, Tailwind",
 * "Postgres (Neon; pglite nos testes)") into names with their offsets:
 * separators inside parentheses don't split, a parenthesis and a category
 * prefix aren't part of the name, and long phrases are left out.
 */
export function splitNames(
  text: string,
  offset = 0,
  { anyLength = false }: { anyLength?: boolean } = {}
) {
  return listPieces(text, offset, anyLength)
    .filter((piece) => !piece.prose)
    .map(({ name, from, to }) => ({ name, from, to }));
}

/**
 * The pieces of a list that are prose rather than names (“na Contrary”,
 * “sei o que são”, “quando usar”): splitNames leaves them out, so a note
 * written among names is lost and the names after it read as listed.
 */
export function listProse(text: string, offset = 0) {
  return listPieces(text, offset, false)
    .filter((piece) => piece.prose)
    .map(({ name, from, to }) => ({ name, from, to }));
}

function listPieces(text: string, offset: number, anyLength: boolean) {
  const parts: Array<{ text: string; start: number }> = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i <= text.length; i++) {
    const char = text[i];
    if (char === "(" || char === "[") depth++;
    else if ((char === ")" || char === "]") && depth) depth--;
    else if (i === text.length || (!depth && (char === "," || char === ";"))) {
      parts.push({ text: text.slice(start, i), start });
      start = i + 1;
    }
  }

  const names: Array<{
    name: string;
    from: number;
    to: number;
    prose: boolean;
  }> = [];
  for (const part of parts) {
    let cursor = part.start;
    for (const piece of part.text.split(/\s+(?:e|and)\s+/)) {
      const at = text.indexOf(piece, cursor);
      cursor = at + piece.length;
      let name = piece.replace(/\s*[([].*$/, "");
      const colon = name.lastIndexOf(":");
      if (colon >= 0) name = name.slice(colon + 1);
      name = name
        .trim()
        .replace(/[.)\]]+$/, "")
        .trim();
      const words = name.split(/\s+/);
      if (!name) continue;
      const prose =
        !anyLength &&
        (words.length > maxNameWords ||
          proseStarts.has(words[0].toLowerCase()));
      const from = offset + at + piece.indexOf(name);
      names.push({ name, from, to: from + name.length, prose });
    }
  }
  return names;
}

const separator = /\s+—\s+/;

function lintSections(structure: ProfileStructure, blocks: ProfileBlock[]) {
  const findings: ProfileFinding[] = [];
  const all = structure.sections.filter((s) => s.key);
  const firsts = new Set<string>();
  const present = all.filter((section) => {
    if (!firsts.has(section.key!)) {
      firsts.add(section.key!);
      return true;
    }
    findings.push(
      finding(
        "duplicateSection",
        section.heading,
        whole(blocks[section.heading]),
        { params: { section: section.key as string } }
      )
    );
    return false;
  });
  for (const key of profileSectionKeys) {
    // Projects is optional: the Add menu creates it when wanted.
    if (key === "addenda" || key === "projects") continue;
    if (!present.some((section) => section.key === key)) {
      findings.push(
        finding(
          "missingSection",
          null,
          { from: 0, to: 0 },
          {
            params: { section: key },
          }
        )
      );
    }
  }
  let last = -1;
  for (const section of present) {
    const order = profileSectionKeys.indexOf(section.key!);
    if (order < last) {
      findings.push(
        finding(
          "sectionOrder",
          section.heading,
          whole(blocks[section.heading]),
          {
            params: { section: section.key as string },
          }
        )
      );
    } else {
      last = order;
    }
  }
  return findings;
}

function lintExperiences(structure: ProfileStructure, blocks: ProfileBlock[]) {
  const findings: ProfileFinding[] = [];
  let previous: { start: string; end: string } | null = null;
  for (const experience of structure.experiences) {
    const heading = blocks[experience.heading];
    if (!experience.parsed) {
      findings.push(
        finding("experienceTitle", experience.heading, whole(heading), {
          fixable: !!readLooseTitle(experience.rawTitle),
        })
      );
    }

    const notDone = experience.fields.notDone;
    if (!notDone || (!notDone.value && !notDone.children.length)) {
      findings.push(
        finding(
          "missingNotDone",
          notDone?.line ?? experience.heading,
          whole(blocks[notDone?.line ?? experience.heading])
        )
      );
    }

    const results = experience.fields.results;
    if (results) {
      const lines = [results.line, ...results.children];
      for (const line of lines) {
        const text = blocks[line].text;
        if (hasFigure(text) && !findMarks(text).length) {
          findings.push(finding("unmarkedFigure", line, whole(blocks[line])));
        }
      }
    }

    if (experience.parsed) {
      const { start, end } = experience.parsed.range;
      const current = { start, end: end === "present" ? "9999-12" : end };
      if (previous) {
        if (current.start > previous.start) {
          findings.push(
            finding("experienceOrder", experience.heading, whole(heading))
          );
        } else if (current.end > previous.start) {
          findings.push(
            finding("experienceOverlap", experience.heading, whole(heading))
          );
        }
      }
      previous = current;
    }
  }
  return findings;
}

/**
 * A project's heading in its format and its results' figures marked (the
 * experience's rules where they fit; no "what I did not do" is demanded).
 */
function lintProjects(structure: ProfileStructure, blocks: ProfileBlock[]) {
  const findings: ProfileFinding[] = [];
  for (const project of structure.projects) {
    const heading = blocks[project.heading];
    if (!project.parsed) {
      findings.push(
        finding("projectTitle", project.heading, whole(heading), {
          fixable: !!readLooseProjectTitle(project.rawTitle),
        })
      );
    }
    const results = project.fields.results;
    if (results) {
      for (const line of [results.line, ...results.children]) {
        const text = blocks[line].text;
        if (hasFigure(text) && !findMarks(text).length) {
          findings.push(finding("unmarkedFigure", line, whole(blocks[line])));
        }
      }
    }
  }
  return findings;
}

/** Every mark not written the canonical way, anywhere in the document. */
function lintMarks(structure: ProfileStructure, blocks: ProfileBlock[]) {
  const findings: ProfileFinding[] = [];
  blocks.forEach((block, line) => {
    for (const match of findMarks(block.text)) {
      if (match.text !== canonicalMarkText(match, structure.language)) {
        findings.push(finding("markFormat", line, match));
      }
    }
  });
  return findings;
}

const educationStatus =
  /^(?:conclu[ií]d[oa]|completed)(?:\s+(?:em|in)\s+(\S+))?$|^(?:em andamento até|em andamento ate|in progress until)\s+(\S+)$/i;

const certificationStatus =
  /^(?:v[aá]lida|valid|em renova[cç][aã]o|renewing)$|^(?:expirada|expired)(?:\s+(?:em|in)\s+(\S+))?$/i;

/** The date's offset in the line, for a finding on just the date. */
function dateFinding(line: number, text: string, date: string) {
  const from = text.lastIndexOf(date);
  return finding(
    "dateFormat",
    line,
    { from, to: from + date.length },
    {
      fixable: !!readMonth(date),
    }
  );
}

function lintCredentials(structure: ProfileStructure, blocks: ProfileBlock[]) {
  const findings: ProfileFinding[] = [];
  const education = sectionOf(structure, "education");
  for (
    let line = education?.start ?? 0;
    education && line < education.end;
    line++
  ) {
    const block = blocks[line];
    if (block.type !== "item" || block.depth) continue;
    const parts = block.text.split(separator);
    const status = educationStatus.exec(parts[2]?.trim() ?? "");
    if (parts.length !== 3 || !status) {
      findings.push(finding("educationFormat", line, whole(block)));
      continue;
    }
    const date = status[1] ?? status[2];
    if (date && !canonicalMonth.test(date) && !/^\d{4}$/.test(date)) {
      findings.push(dateFinding(line, block.text, date));
    }
  }

  const certifications = sectionOf(structure, "certifications");
  for (
    let line = certifications?.start ?? 0;
    certifications && line < certifications.end;
    line++
  ) {
    const block = blocks[line];
    if (block.type !== "item" || block.depth) continue;
    const parts = block.text.split(separator);
    if (parts.length === 3) {
      findings.push(finding("certificationStatus", line, whole(block)));
      continue;
    }
    if (parts.length !== 4) {
      findings.push(finding("certificationFormat", line, whole(block)));
      continue;
    }
    const status = certificationStatus.exec(parts[3].trim());
    if (!status) {
      // A status to fill (Fix format leaves a blank) or one we don't know.
      const from = block.text.lastIndexOf(parts[3]);
      findings.push(
        finding(
          "certificationStatus",
          line,
          { from, to: block.text.length },
          {
            fixable: false,
          }
        )
      );
      continue;
    }
    const issued = parts[2].trim();
    if (!canonicalMonth.test(issued) && !/^\d{4}$/.test(issued)) {
      findings.push(
        dateFinding(
          line,
          block.text.slice(0, block.text.lastIndexOf(parts[3])),
          issued
        )
      );
    }
    if (/^(expirada|expired)/i.test(parts[3].trim())) {
      if (!status[1]) {
        findings.push(finding("expiredWithoutDate", line, whole(block)));
      } else if (!canonicalMonth.test(status[1])) {
        findings.push(dateFinding(line, block.text, status[1]));
      }
    }
  }
  return findings;
}

type Competency = {
  name: string;
  // Null for a name on a line without a level.
  level: CompetencyLevel | null;
  line: number;
  from: number;
  to: number;
};

function readCompetencies(structure: ProfileStructure, blocks: ProfileBlock[]) {
  const findings: ProfileFinding[] = [];
  const competencies: Competency[] = [];
  const section = sectionOf(structure, "competencies");
  // Items under a level's line belong to that level; a line without a level
  // is a format finding, but its names still count as known competencies.
  let level: CompetencyLevel | null = null;
  for (let line = section?.start ?? 0; section && line < section.end; line++) {
    const block = blocks[line];
    if (block.type !== "item") continue;
    const labelled = splitLabel(block.text);
    if (!block.depth) {
      level = labelled ? competencyLevelOf(labelled.label) : null;
      if (!level) findings.push(finding("competencyLevel", line, whole(block)));
    }
    const value =
      labelled && competencyLevelOf(labelled.label) ? labelled : null;
    const names = value
      ? splitNames(value.value, value.valueStart)
      : splitNames(labelled?.value ?? block.text, labelled?.valueStart ?? 0);
    if (value) {
      for (const note of listProse(value.value, value.valueStart)) {
        findings.push(
          finding("competencyNote", line, note, {
            params: { note: note.name },
          })
        );
      }
    }
    for (const name of names) {
      competencies.push({ ...name, level, line });
    }
  }
  return { findings, competencies };
}

function normalizeName(name: string) {
  return normalizeLabel(name).replace(/\s+/g, " ");
}

/** Whether `text` names `name` as a whole word, whatever case or accents. */
export function mentions(text: string, name: string) {
  const escaped = normalizeName(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    `(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`,
    "u"
  ).test(normalizeName(text));
}

function lintCompetencies(structure: ProfileStructure, blocks: ProfileBlock[]) {
  const { findings, competencies } = readCompetencies(structure, blocks);
  if (!sectionOf(structure, "competencies")) return findings;
  const known = new Map(competencies.map((c) => [normalizeName(c.name), c]));
  const competencySection = sectionOf(structure, "competencies");
  const competencyText = competencySection
    ? blocks
        .slice(competencySection.start, competencySection.end)
        .map((block) => block.text)
        .join("\n")
    : "";

  const reported = new Set<string>();
  // A tool named in a project counts like one named in an experience.
  for (const experience of [...structure.experiences, ...structure.projects]) {
    const tools = experience.fields.tools;
    if (!tools) continue;
    const block = blocks[tools.line];
    const labelled = splitLabel(block.text);
    const names = [
      ...splitNames(tools.value, labelled?.valueStart ?? 0).map((n) => ({
        ...n,
        line: tools.line,
      })),
      ...tools.children.flatMap((line) =>
        splitNames(blocks[line].text).map((n) => ({ ...n, line }))
      ),
    ];
    for (const tool of names) {
      // Each missing name is marked once, where it first appears.
      if (reported.has(normalizeName(tool.name))) continue;
      const competency = known.get(normalizeName(tool.name));
      if (!competency && !mentions(competencyText, tool.name)) {
        reported.add(normalizeName(tool.name));
        findings.push(
          finding("competencyMissing", tool.line, tool, {
            params: { name: tool.name },
          })
        );
      } else if (competency?.level === "studied") {
        findings.push(
          finding("studiedUsed", tool.line, tool, {
            params: { name: tool.name },
          })
        );
      }
    }
  }

  // An experience or a project backs a competency.
  const experienceText = ["experience" as const, "projects" as const]
    .flatMap((key) => {
      const section = sectionOf(structure, key);
      return section
        ? blocks.slice(section.start, section.end).map((block) => block.text)
        : [];
    })
    .join("\n");
  // What was only studied, and concepts, need no experience behind them.
  for (const competency of competencies) {
    if (competency.level === "studied" || isConceptLevel(competency.level)) {
      continue;
    }
    if (!mentions(experienceText, competency.name)) {
      findings.push(
        finding("competencyUnbacked", competency.line, competency, {
          params: { name: competency.name },
        })
      );
    }
  }
  return findings;
}

function lintPublicNames(structure: ProfileStructure, blocks: ProfileBlock[]) {
  const findings: ProfileFinding[] = [];
  const rules = sectionOf(structure, "rules");
  if (!rules) return findings;
  for (const { line, value } of publicNameValues(blocks, rules)) {
    for (const entry of parsePublicNames(value).malformed) {
      findings.push(
        finding("publicNameFormat", line, whole(blocks[line]), {
          params: { entry },
        })
      );
    }
  }
  return findings;
}

function lintTranslations(structure: ProfileStructure, blocks: ProfileBlock[]) {
  const findings: ProfileFinding[] = [];
  const rules = sectionOf(structure, "rules");
  if (!rules) return findings;
  for (const { line, value } of translationValues(blocks, rules)) {
    for (const entry of parseTranslations(value).malformed) {
      findings.push(
        finding("translationFormat", line, whole(blocks[line]), {
          params: { entry },
        })
      );
    }
  }
  return findings;
}

function lintAddenda(structure: ProfileStructure, blocks: ProfileBlock[]) {
  const findings: ProfileFinding[] = [];
  const addenda = sectionOf(structure, "addenda");
  for (let line = addenda?.start ?? 0; addenda && line < addenda.end; line++) {
    const block = blocks[line];
    if (block.type === "heading" || !block.text.trim()) continue;
    findings.push(finding("addendumToPlace", line, whole(block)));
  }
  return findings;
}

/**
 * The deterministic check of the profile (profile spec, "The linter"), the
 * same in the browser as the user types and on the server when the draft is
 * saved or published.
 */
export function lintProfile(blocks: ProfileBlock[]): ProfileFinding[] {
  const structure = readStructure(blocks);
  return [
    ...lintSections(structure, blocks),
    ...lintExperiences(structure, blocks),
    ...lintProjects(structure, blocks),
    ...lintMarks(structure, blocks),
    ...lintCredentials(structure, blocks),
    ...lintCompetencies(structure, blocks),
    ...lintPublicNames(structure, blocks),
    ...lintTranslations(structure, blocks),
    ...lintAddenda(structure, blocks),
  ].sort((a, b) => (a.line ?? -1) - (b.line ?? -1) || a.from - b.from);
}

export function hasFormatErrors(findings: ProfileFinding[]) {
  return findings.some((f) => f.kind === "format");
}
