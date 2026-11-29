"use client";

import { useState, type ReactNode } from "react";

import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, ChevronRight, Send } from "lucide-react";
import { useRouter } from "next/navigation";

import type {
  CoverageReviewView,
  CoverageView,
  VersionView,
} from "@repo/api/domains/documents/schemas/document-view";
import { formatPeriod } from "@repo/api/domains/documents/rendering/output-conventions";
import { useTranslation } from "@repo/intl/use-translation";
import { Button } from "@repo/web/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@repo/web/components/ui/collapsible";
import { toast } from "@repo/web/components/ui/sonner";
import { cn } from "@repo/web/lib/utils";

import { useTRPC } from "~/tools/trpc/client";

import { focusDocumentLine } from "../utils/focus-line";
import { findPassage, type PassageTarget } from "../utils/passages";
import { oldestWithBullets, pageLimitText } from "../utils/version-checks";
import { useDocumentAgent } from "./document-agent-context";
import { ProfilePassage } from "./line-trace";
import { StaleReviewNotice } from "./review-again";

type Finding = CoverageView["findings"][number];

/**
 * A resume version's coverage review (resume spec, "Coverage review"): the
 * code checks' findings first, since they block the document until fixed,
 * then the AI review of the version, section by section, ending with the
 * method's statement.
 */
export function CoverageReviewBlock({ version }: { version: VersionView }) {
  const t = useTranslation();
  const coverage = version.coverage;
  if (!coverage) return null;
  const { findings, review } = coverage;

  return (
    <div className="bg-card flex flex-col gap-2 rounded-lg border p-2.5 text-xs">
      <p className="text-sm font-medium">
        {t.formatMessage({ defaultMessage: "Coverage review" })}
      </p>

      {findings.length > 0 ? (
        <div className="bg-muted/50 flex flex-col gap-1.5 rounded-lg border p-2.5">
          <p className="flex items-center gap-1.5 font-medium">
            <AlertTriangle className="text-warning size-3.5 shrink-0" />
            {t.formatMessage({
              defaultMessage:
                "Worth a look before you send it; you can still download it",
            })}
          </p>
          <ul className="flex flex-col gap-1">
            {findings.map((finding, index) => (
              <li key={index}>
                <FindingItem finding={finding} version={version} />
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-muted-foreground">
          {t.formatMessage({
            defaultMessage: "Nothing to fix: every check passes.",
          })}
        </p>
      )}

      {review ? (
        <>
          {!coverage.current && version.content.kind === "resume" && (
            <StaleReviewNotice />
          )}
          {!coverage.current && version.content.kind !== "resume" && (
            <p className="text-muted-foreground">
              {t.formatMessage({
                defaultMessage:
                  "This review is of an earlier change of this version: your later edits aren't reviewed, but the checks above are.",
              })}
            </p>
          )}
          {/* A new review starts with nothing sent. */}
          <ReviewSections key={review.id} review={review} version={version} />
        </>
      ) : (
        <p className="text-muted-foreground">
          {t.formatMessage({
            defaultMessage:
              "This version has no AI review; only the checks above run on it.",
          })}
        </p>
      )}
    </div>
  );
}

/** One finding in plain words; clicking it brings the line into view. */
function FindingItem({
  finding,
  version,
}: {
  finding: Finding;
  version: VersionView;
}) {
  const text = useFindingLabel()(finding, version);
  const anchored = finding.lineId !== null || finding.positionId !== null;
  return anchored ? (
    <button
      type="button"
      className="text-left hover:underline"
      onClick={() => focusDocumentLine(finding)}
    >
      {text}
    </button>
  ) : (
    <span>{text}</span>
  );
}

/** The wording of a finding, from its code and what the check recorded. */
export function useFindingLabel() {
  const t = useTranslation();
  return (finding: Finding, version: VersionView) =>
    findingText(t, finding, version);
}

/** The profile field a finding calls untranslated, in a word. */
function untranslatedFieldLabel(
  t: ReturnType<typeof useTranslation>,
  field: string
) {
  switch (field) {
    case "employer":
      return t.formatMessage({ defaultMessage: "employer" });
    case "title":
      return t.formatMessage({ defaultMessage: "title" });
    case "city":
      return t.formatMessage({ defaultMessage: "city" });
    case "credential":
      return t.formatMessage({ defaultMessage: "credential" });
    case "institution":
      return t.formatMessage({ defaultMessage: "institution" });
    default:
      return t.formatMessage({ defaultMessage: "level" });
  }
}

/** How old the position behind a finding is, as a noun phrase. */
function positionAgeLabel(t: ReturnType<typeof useTranslation>, age: string) {
  switch (age) {
    case "recent":
      return t.formatMessage({ defaultMessage: "a recent position" });
    case "older":
      return t.formatMessage({ defaultMessage: "an older position" });
    default:
      return t.formatMessage({ defaultMessage: "a very old position" });
  }
}

function findingText(
  t: ReturnType<typeof useTranslation>,
  finding: Finding,
  version: VersionView
) {
  const { text, params } = finding;
  const str = (key: string) => String(params[key] ?? "");
  switch (finding.code) {
    case "notInProfile":
      return t.formatMessage(
        {
          defaultMessage:
            "“{text}” is not in your profile. Add it there to keep it for your next documents, or ignore this.",
        },
        { text }
      );
    case "figure":
      return t.formatMessage(
        {
          defaultMessage:
            "“{text}” has a number your profile doesn't mark as measured ({figures}).",
        },
        { text, figures: str("figures") }
      );
    case "neverInclude":
      return t.formatMessage(
        {
          defaultMessage:
            "“{text}” names something your communication rules say never to include ({term}).",
        },
        { text, term: str("term") }
      );
    case "publicName":
      return t.formatMessage(
        {
          defaultMessage:
            "“{text}” still uses “{term}”, which your profile writes as “{publicName}” in public documents. You can generate the file anyway.",
        },
        { text, term: str("term"), publicName: str("publicName") }
      );
    case "untranslated":
      return t.formatMessage(
        {
          defaultMessage:
            "Not translated: “{text}” ({field}) is still in your profile's language. Edit it here, or add a translation to your profile so every document in this language uses it.",
        },
        { text, field: untranslatedFieldLabel(t, str("field")) }
      );
    case "neverClaim":
      return t.formatMessage(
        {
          defaultMessage:
            "“{text}” claims something your communication rules say never to claim ({term}).",
        },
        { text, term: str("term") }
      );
    case "notDone":
      return t.formatMessage(
        {
          defaultMessage:
            "“{text}” names {name}, which your profile says you did not do at this position.",
        },
        { text, name: str("name") }
      );
    case "studied":
      return t.formatMessage(
        {
          defaultMessage:
            "“{text}” names {name}, which your profile marks as only studied.",
        },
        { text, name: str("name") }
      );
    case "lockedFact":
      return "employer" in params
        ? t.formatMessage(
            {
              defaultMessage:
                "{text}: employer, title or dates differ from your profile ({title}, {employer}, {period}).",
            },
            {
              text,
              title: str("title"),
              employer: str("employer"),
              period: formatPeriod(
                str("startDate") || null,
                str("endDate") || null,
                version.language
              ),
            }
          )
        : t.formatMessage(
            { defaultMessage: "{text}: your profile has no such position." },
            { text }
          );
    case "bulletCount":
      return t.formatMessage(
        {
          defaultMessage:
            "{text}: {count}, over the {limit} your settings allow for {age}.",
        },
        {
          text,
          count: t.formatMessage(
            {
              defaultMessage:
                "{count, plural, =0 {no bullets} one {# bullet} other {# bullets}}",
            },
            { count: Number(params.count ?? 0) }
          ),
          limit: Number(params.limit ?? 0),
          age: positionAgeLabel(t, str("age")),
        }
      );
    case "paragraphs":
      return t.formatMessage(
        {
          defaultMessage:
            "The letter has {count, plural, =0 {no paragraphs} one {# paragraph} other {# paragraphs}}, over the {limit} this document was written with. Merge or cut a paragraph.",
        },
        {
          count: Number(params.count ?? 0),
          limit: Number(params.limit ?? 0),
        }
      );
    case "pages":
      return pageLimitText(t, {
        pages: t.formatNumber(Number(params.pages ?? version.pages)),
        limit: Number(params.maxPages ?? version.maxPages),
        measured: version.pdf.ready,
        position: oldestWithBullets(version),
      });
    case "bulletShape": {
      const problems = str("problems").split(",");
      const reasons = [
        problems.includes("techList")
          ? t.formatMessage({
              defaultMessage: "it is only a list of technologies",
            })
          : null,
        problems.includes("tooLong")
          ? t.formatMessage({
              defaultMessage: "it is longer than about three lines",
            })
          : null,
        problems.includes("opening")
          ? t.formatMessage({
              defaultMessage: "it doesn't open with an action verb",
            })
          : null,
        problems.includes("unsupportedClaim")
          ? t.formatMessage(
              {
                defaultMessage:
                  "it claims “{claims}”, which the profile lines it rests on don't show",
              },
              { claims: str("claims") }
            )
          : null,
      ].filter(Boolean);
      return t.formatMessage(
        {
          defaultMessage:
            "“{text}” could follow the action, result, how format better: {reasons}.",
        },
        { text, reasons: reasons.join("; ") }
      );
    }
    case "veryOld":
      return t.formatMessage(
        {
          defaultMessage:
            "{text} is over {years} years old and no requirement of this document justifies keeping it.",
        },
        { text, years: Number(params.years ?? 0) }
      );
  }
}

/** The AI review, a collapsible section per block of the method's report. */
function ReviewSections({
  review,
  version,
}: {
  review: CoverageReviewView;
  version: VersionView;
}) {
  const t = useTranslation();
  const router = useRouter();
  const trpc = useTRPC();
  // Sent once: the suggestion waits in the profile's draft.
  const [sent, setSent] = useState<string[]>([]);
  const sendToProfile = useMutation(
    trpc.documents.sendToProfile.mutationOptions({
      onSuccess: (_, input) => {
        setSent((rows) => [...rows, input.lineId]);
        toast.success(
          t.formatMessage({
            defaultMessage: "The suggestion is waiting for you in My career.",
          }),
          {
            action: {
              label: t.formatMessage({ defaultMessage: "Open My career" }),
              onClick: () => router.push("/app/career"),
            },
          }
        );
      },
      onError: (error) =>
        toast.error(
          error.data?.code === "CONFLICT"
            ? t.formatMessage({
                defaultMessage: "Your profile already has this line.",
              })
            : t.formatMessage({
                defaultMessage: "This line couldn't be sent to your profile.",
              })
        ),
    })
  );
  const { sources } = review;
  const purpose =
    sources.purpose.kind === "focus"
      ? version.content.kind === "linkedin"
        ? t.formatMessage({
            defaultMessage: "Your career as your profile states it",
          })
        : sources.purpose.focus
      : sources.purpose.title && sources.purpose.company
        ? t.formatMessage(
            { defaultMessage: "{title} at {company}" },
            {
              title: sources.purpose.title,
              company: sources.purpose.company,
            }
          )
        : (sources.purpose.title ??
          sources.purpose.company ??
          t.formatMessage({ defaultMessage: "this opening" }));
  // Only where an editor has lent its lines (not LinkedIn's own editor).
  const context = useDocumentAgent();
  const agent = context && context.passages.length > 0 ? context : null;
  const found = (line: PassageTarget) =>
    agent !== null && findPassage(agent.passages, line) >= 0;
  // A review item that quotes a line lights the passage up under the
  // pointer; one whose quote is gone from the text does nothing.
  const passageProps = (line: PassageTarget) =>
    agent && found(line)
      ? {
          onMouseEnter: () => agent.hoverPassage(line),
          onMouseLeave: () => agent.hoverPassage(null),
        }
      : {};
  const toLine = (line: PassageTarget & { lineText: string }) => {
    const quote = t.formatMessage(
      { defaultMessage: "“{quote}”" },
      { quote: line.lineText }
    );
    // Beside no editor (LinkedIn text), the line's id is all there is.
    if (!agent) {
      return line.lineId ? (
        <button
          type="button"
          className="cursor-pointer text-left hover:underline"
          onClick={() =>
            focusDocumentLine({ lineId: line.lineId, positionId: null })
          }
        >
          {quote}
        </button>
      ) : (
        <span>{quote}</span>
      );
    }
    return found(line) ? (
      <button
        type="button"
        className="cursor-pointer text-left hover:underline"
        onClick={() => agent.passageHooks.current?.goTo(line)}
      >
        {quote}
      </button>
    ) : (
      <span>{quote}</span>
    );
  };

  return (
    <div className="flex flex-col gap-1">
      <ReviewSection
        title={t.formatMessage({ defaultMessage: "Sources used" })}
      >
        <p>
          {t.formatMessage(
            {
              defaultMessage: "{profile} · {purpose} · {instructions}",
            },
            {
              profile:
                sources.profileVersionNumber === null ||
                sources.profileVersionNumber === undefined
                  ? t.formatMessage({ defaultMessage: "Your profile" })
                  : t.formatMessage(
                      { defaultMessage: "Profile version {version}" },
                      { version: sources.profileVersionNumber }
                    ),
              purpose,
              instructions: t.formatMessage(
                {
                  defaultMessage:
                    "{instructions, plural, =0 {no instructions} one {# instruction} other {# instructions}}",
                },
                { instructions: sources.instructions }
              ),
            }
          )}
        </p>
      </ReviewSection>

      <ReviewSection
        title={t.formatMessage({ defaultMessage: "Preserved" })}
        count={review.preserved.length}
      >
        <ul className="flex flex-col gap-0.5">
          {review.preserved.map((entry) => (
            <li key={entry.positionId}>
              {t.formatMessage(
                {
                  defaultMessage:
                    "{employer} — {title} · {period} · {bullets, plural, =0 {no bullets} one {# bullet} other {# bullets}}",
                },
                {
                  employer: entry.employer,
                  title: entry.title,
                  period: formatPeriod(
                    entry.startDate,
                    entry.endDate,
                    version.language
                  ),
                  bullets: entry.bullets,
                }
              )}
              {entry.relevance && (
                <span className="text-muted-foreground block">
                  {t.formatMessage(
                    { defaultMessage: "Included for: {requirement}" },
                    { requirement: entry.relevance }
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
      </ReviewSection>

      <ReviewSection
        title={t.formatMessage({ defaultMessage: "Strong coverage" })}
        count={review.strong.length}
      >
        <ul className="flex flex-col gap-2">
          {review.strong.map((row, index) => (
            <li
              key={index}
              className="flex flex-col gap-0.5"
              {...passageProps(row)}
            >
              <span className="font-medium">{row.requirement}</span>
              {toLine(row)}
              <div className="text-muted-foreground border-l-2 pl-2">
                <ProfilePassage passage={row.evidence} />
              </div>
            </li>
          ))}
        </ul>
      </ReviewSection>

      <ReviewSection
        title={t.formatMessage({ defaultMessage: "Partial coverage" })}
        count={review.partial.length}
      >
        <ul className="flex flex-col gap-1">
          {review.partial.map((row, index) => (
            <li key={index} className="flex flex-col gap-0.5">
              <span className="font-medium">{row.requirement}</span>
              <span className="text-muted-foreground">{row.explanation}</span>
            </li>
          ))}
        </ul>
      </ReviewSection>

      <ReviewSection
        title={t.formatMessage({ defaultMessage: "Gaps not invented" })}
        count={review.gaps.length}
      >
        <ul className="flex flex-col gap-1">
          {review.gaps.map((gap) => (
            <li key={gap} className="flex flex-col gap-0.5">
              <span className="font-medium">{gap}</span>
              <span className="text-muted-foreground">
                {t.formatMessage({
                  defaultMessage: "No evidence in your profile.",
                })}
              </span>
            </li>
          ))}
        </ul>
      </ReviewSection>

      <ReviewSection
        title={t.formatMessage({ defaultMessage: "Inconsistencies" })}
        count={review.inconsistencies.length}
        defaultOpen={review.inconsistencies.length > 0}
        attention={review.inconsistencies.length > 0}
      >
        <ul className="flex flex-col gap-1">
          {review.inconsistencies.map((row, index) => (
            <li
              key={index}
              className="flex flex-col gap-0.5"
              {...passageProps(row)}
            >
              {toLine(row)}
              <span className="text-muted-foreground">{row.explanation}</span>
            </li>
          ))}
        </ul>
      </ReviewSection>

      <ReviewSection
        title={t.formatMessage({ defaultMessage: "Suggestions" })}
        count={review.suggestions.length}
        defaultOpen={review.suggestions.length > 0}
      >
        <ul className="flex flex-col gap-2">
          {review.suggestions.map((row, index) => {
            const { lineId } = row;
            const done = lineId !== null && sent.includes(lineId);
            return (
              <li
                key={index}
                className="flex flex-col gap-1"
                {...(row.lineText ? passageProps(row) : {})}
              >
                {row.lineText
                  ? toLine({ lineId, lineText: row.lineText })
                  : null}
                <span>{row.text}</span>
                {row.kind === "profile" && lineId && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="self-start"
                    disabled={done || sendToProfile.isPending}
                    onClick={() =>
                      sendToProfile.mutate({
                        coverageReviewId: review.id,
                        lineId,
                      })
                    }
                  >
                    <Send />
                    {done
                      ? t.formatMessage({
                          defaultMessage: "Sent to my profile",
                        })
                      : t.formatMessage({
                          defaultMessage: "Send to my profile",
                        })}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </ReviewSection>

      <blockquote className="border-primary/40 text-muted-foreground mt-1 border-l-2 pl-2 italic">
        {review.statement}
      </blockquote>
    </div>
  );
}

/** A block of the review, folded by default, with how many items it has. */
function ReviewSection({
  title,
  count,
  defaultOpen = false,
  attention = false,
  children,
}: {
  title: string;
  count?: number;
  defaultOpen?: boolean;
  attention?: boolean;
  children: ReactNode;
}) {
  const t = useTranslation();
  const [open, setOpen] = useState(defaultOpen);
  const empty = count === 0;
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger
        className={cn(
          "flex w-full items-center gap-1 py-0.5 text-left",
          empty && "text-muted-foreground"
        )}
      >
        <ChevronRight
          className={cn("size-3.5 transition-transform", open && "rotate-90")}
        />
        <span className={cn("font-medium", attention && "text-warning")}>
          {title}
        </span>
        {count !== undefined && (
          <span className="text-muted-foreground">
            {t.formatMessage(
              { defaultMessage: "({count, number})" },
              { count }
            )}
          </span>
        )}
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-1 pb-1.5 pl-4.5">
        {empty ? (
          <p className="text-muted-foreground">
            {t.formatMessage({ defaultMessage: "Nothing here." })}
          </p>
        ) : (
          children
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
