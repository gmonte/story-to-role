import { trimToPages } from "../generation/resume-checks";
import type { OutputLanguage } from "../schemas/document";
import type { ExperienceAge } from "../schemas/generation-settings";
import type { ResumeContent } from "../schemas/resume-content";
import { maxDensityStep } from "./pdf-density";
import { renderResumeFitted, renderResumePdf } from "./resume-pdf";

/**
 * A draft's length as its PDF will print it (resume spec, "Generation
 * settings"): the PDF tightens its spacing to fit the page limit, so a
 * draft the character estimate puts at 2.1 pages may still print on 2.
 * Rendered at the tightest spacing: within the limit, the pages it prints
 * on; over it even so, the larger of the estimate and those pages.
 */
export async function measurePages(input: {
  content: ResumeContent;
  language: OutputLanguage;
  maxPages: number;
  estimate: number;
}) {
  if (input.estimate <= input.maxPages) return input.estimate;
  const tightest = await renderResumePdf({
    content: input.content,
    language: input.language,
    step: maxDensityStep,
  });
  return tightest.pages <= input.maxPages
    ? tightest.pages
    : Math.max(input.estimate, tightest.pages);
}

/**
 * Makes a resume fit its page limit in the real PDF (resume spec,
 * "Generation settings"): the estimate shortens first, then each render
 * that still runs over shortens one step more, in the settings' order and
 * rewriting nothing. Returns the content with the PDF it renders to, ready
 * to cache. When only recent experiences are left to cut it stops, and the
 * user sees the length warning instead.
 */
export async function fitToPages(input: {
  content: ResumeContent;
  language: OutputLanguage;
  maxPages: number;
  ages: Map<string, ExperienceAge>;
}) {
  const { maxPages, ages } = input;
  let content = trimToPages(input.content, maxPages, ages);
  let target = maxPages;
  for (;;) {
    // Density first: tighter spacing before any line is cut.
    const rendered = await renderResumeFitted({
      content,
      language: input.language,
      maxPages,
    });
    if (rendered.pages <= maxPages) return { content, ...rendered };
    // Aim the estimate lower until it shortens something more.
    let trimmed = content;
    while (trimmed === content && target > 0) {
      target -= 0.05;
      trimmed = trimToPages(content, target, ages);
    }
    // Nothing left to cut: the user sees the length warning.
    if (trimmed === content) return { content, ...rendered };
    content = trimmed;
  }
}
